import { Prisma, type PrismaClient } from "@prisma/client";
import { rawPrisma } from "./client";

export class TenantIsolationError extends Error {
  constructor(message = "Tenant isolation check failed") {
    super(message);
    this.name = "TenantIsolationError";
  }
}

/**
 * Every model with an organizationId column is a tenant table, plus Organization
 * itself. New module tables are picked up automatically.
 */
const TENANT_MODELS = new Set([
  "Organization",
  ...Prisma.dmmf.datamodel.models
    .filter((model) => model.fields.some((field) => field.name === "organizationId"))
    .map((model) => model.name),
]);

export function tenantModelNames(): string[] {
  return [...TENANT_MODELS].sort();
}

const SCOPED_BY_ID = new Set(["Organization"]);

const READ_WRITE = new Set([
  "findMany",
  "findFirst",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  // Grouped counts and totals take a where like the reads above: it gets the same organization filter.
  "groupBy",
  "aggregate",
  "create",
  "updateMany",
  "deleteMany",
]);

export function assertOrgId(orgId: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) {
    throw new TenantIsolationError("Organization id must be a UUID");
  }
}

type QueryArgs = {
  where?: Record<string, unknown>;
  data?: Record<string, unknown> | Record<string, unknown>[];
};

function scopeFilter(model: string, orgId: string): Record<string, string> {
  return SCOPED_BY_ID.has(model) ? { id: orgId } : { organizationId: orgId };
}

function scopeArgs(model: string, operation: string, args: QueryArgs, orgId: string): QueryArgs {
  const scope = scopeFilter(model, orgId);
  if (operation === "create") {
    if (model === "Organization") {
      throw new TenantIsolationError("Create organizations from the platform client");
    }
    const data = { ...((args.data as Record<string, unknown> | undefined) ?? {}) };
    if ("organizationId" in data && data.organizationId !== orgId) throw new TenantIsolationError();
    return { ...args, data: { ...data, organizationId: orgId } };
  }
  if (operation === "findUnique" || operation === "findUniqueOrThrow") return args;
  if (!READ_WRITE.has(operation)) {
    throw new TenantIsolationError(`Unsupported tenant operation ${model}.${operation}`);
  }
  return { ...args, where: { AND: [args.where ?? {}, scope] } };
}

function filterResult(model: string, operation: string, result: unknown, orgId: string): unknown {
  if (operation !== "findUnique" && operation !== "findUniqueOrThrow") return result;
  if (!result || typeof result !== "object") return result;
  const row = result as Record<string, unknown>;
  const key = SCOPED_BY_ID.has(model) ? "id" : "organizationId";
  if (row[key] !== orgId) {
    if (operation === "findUniqueOrThrow") throw new TenantIsolationError();
    return null;
  }
  return result;
}

export function createTenantClient(client: PrismaClient, orgId: string) {
  assertOrgId(orgId);
  return client.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args }) {
          if (!TENANT_MODELS.has(model)) {
            throw new TenantIsolationError(`${model} is not available on the tenant client`);
          }
          const scoped = scopeArgs(model, operation, args as QueryArgs, orgId);
          const delegateName = `${model.charAt(0).toLowerCase()}${model.slice(1)}`;
          const clientRecord = client as unknown as Record<string, Record<string, (value: unknown) => Prisma.PrismaPromise<unknown>>>;
          const delegate = clientRecord[delegateName];
          const run = delegate?.[operation];
          if (!run) throw new TenantIsolationError(`Unsupported tenant operation ${model}.${operation}`);
          // A batch transaction, not an interactive one: BEGIN, the org setting, the query
          // and COMMIT go to the database together on one connection. The interactive form
          // held a pooled connection across four round trips per query and timed out (5 s)
          // under load. set_config(..., true) is still local to this transaction.
          const [, result] = await client.$transaction([
            client.$executeRaw`SELECT set_config('app.current_org_id', ${orgId}, true)`,
            run.call(delegate, scoped),
          ]);
          return filterResult(model, operation, result, orgId);
        },
      },
    },
  });
}

export function tenantDb(orgId: string) {
  return createTenantClient(rawPrisma(), orgId);
}

/** Options for withOrgContext's interactive transaction (Prisma defaults when left out: timeout 5 s, maxWait 2 s). */
export type OrgContextOptions = { timeout?: number; maxWait?: number };

export async function withOrgContext<T>(
  client: PrismaClient,
  orgId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: OrgContextOptions = {},
): Promise<T> {
  assertOrgId(orgId);
  const txOptions = {
    ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
    ...(options.maxWait !== undefined ? { maxWait: options.maxWait } : {}),
  };
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgId}, true)`;
    return fn(tx);
  }, txOptions);
}
