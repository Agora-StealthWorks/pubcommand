import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { platformTx } from "./entitlements";
import { tenantModelNames } from "./tenant";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

/** Console → AI Models tables (ai_calls, ai_model_settings): platform only, never on the tenant client. */
describe("AI Models tables", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const feature = `test.${suffix}`;
  const role = `pubcommand_ai_models_${suffix}`;

  beforeAll(() => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "inherit" });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.aiCall.deleteMany({ where: { feature } });
      await tx.aiModelSetting.deleteMany({ where: { feature } });
    });
    await db.$executeRawUnsafe(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${role}'; EXECUTE 'DROP ROLE ${role}'; END IF; END $$;`);
    await db.$disconnect();
  });

  it("keeps them off the tenant client", () => {
    expect(tenantModelNames()).not.toContain("AiCall");
    expect(tenantModelNames()).not.toContain("AiModelSetting");
  });

  it("stores a call with its replayable request and links test runs to it", async () => {
    const original = await platformTx((tx) =>
      tx.aiCall.create({
        data: { feature, kind: "text", provider: "openrouter", lane: "interactive", requestedModel: "claude-opus-5-5", model: "anthropic/claude-opus-5.5", status: "ok", latencyMs: 1200, costUsd: 0.0123, request: { kind: "text", system: "s", prompt: "hi" }, output: "Hello" },
      }),
    );
    await platformTx((tx) => tx.aiCall.create({ data: { feature, kind: "text", provider: "openrouter", lane: "interactive", requestedModel: "m", model: "m", status: "ok", latencyMs: 900, testRun: true, replayOfId: original.id } }));
    const tests = await platformTx((tx) => tx.aiCall.findMany({ where: { replayOfId: original.id } }));
    expect(tests).toHaveLength(1);
    expect(Number(original.costUsd)).toBeCloseTo(0.0123, 6);
    await platformTx((tx) => tx.aiModelSetting.create({ data: { feature, model: "claude-sonnet-5-5" } }));
    await expect(platformTx((tx) => tx.aiModelSetting.create({ data: { feature, model: "x" } }))).rejects.toThrow();
  });

  it("row-level security hides both tables outside platformTx, even in raw SQL", async () => {
    await db.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT SELECT ON ai_calls, ai_model_settings TO ${role}`);
    await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`);
    const counts = (bypass: boolean) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
        if (bypass) await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
        const calls = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM ai_calls WHERE feature = ${feature}`;
        const settings = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM ai_model_settings WHERE feature = ${feature}`;
        return { calls: Number(calls[0]!.n), settings: Number(settings[0]!.n) };
      });
    expect(await counts(false)).toEqual({ calls: 0, settings: 0 });
    expect(await counts(true)).toEqual({ calls: 2, settings: 1 });
  });
});
