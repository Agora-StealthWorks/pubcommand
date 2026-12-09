import { lookup, resolveCname } from "node:dns/promises";
import { isIP } from "node:net";
import { Prisma, rawPrisma, tenantDb } from "@pubcommand/db";
import { apexOf, isPlatformHost, relativeName } from "../../../../../modules/settings/domains/hostname";
import { parseStoredRecords, recordsFromRailway } from "../../../../../modules/settings/domains/records";
import { statusFromRailway, type DnsRecord, type DomainStatus } from "../../../../../modules/settings/domains/status";
import type { Fetch } from "../domains/cloudflare";
import { RailwayClient } from "../domains/railway";
import { cleanRoomHost } from "./brand-host";

/**
 * Live Rooms → Room address: putting a brand's rooms on its own domain. Server only.
 *
 * 1. Connect: the domain is added to the Webinar Rooms Railway service (ROOMS_RAILWAY_* below) when
 *    PubCommand can reach it, which gives the DNS records to add; otherwise a platform admin adds it
 *    in Railway by hand and may type the CNAME target Railway shows. Stored in rooms_brand_domains.
 * 2. Check: Railway's DNS and certificate status (when registered automatically), the DNS answer for
 *    the name, and an HTTPS request to `https://<domain>/live/api/bot/channels`. Only a 401
 *    `{"error":"unauthorized"}` from Webinar Rooms over HTTPS counts as verified, so a domain is
 *    never handed to Rooms (and to viewers) before it has a working certificate.
 * 3. The caller then PUTs the host to Rooms (`setBrandHost`).
 */

export const ROOMS_RAILWAY_DEFAULT_PORT = 3110;

export const ROOMS_RAILWAY_ENV = [
  { name: "ROOMS_RAILWAY_PROJECT_ID", purpose: "The Railway project of the Webinar Rooms service." },
  { name: "ROOMS_RAILWAY_SERVICE_ID", purpose: "The Webinar Rooms web service the room domains are added to." },
  { name: "ROOMS_RAILWAY_ENVIRONMENT_ID", purpose: "The Railway environment (production) of that service." },
] as const;

/** The Railway client for the Webinar Rooms service, or why there is none. Token: ROOMS_RAILWAY_API_TOKEN, else RAILWAY_API_TOKEN. */
export function roomsRailwayFromEnv(env: NodeJS.ProcessEnv = process.env, fetcher?: Fetch): { client: RailwayClient | null; missing: string[] } {
  const token = env.ROOMS_RAILWAY_API_TOKEN?.trim() || env.RAILWAY_API_TOKEN?.trim();
  const missing: string[] = ROOMS_RAILWAY_ENV.filter((v) => !env[v.name]?.trim()).map((v) => v.name);
  if (!token) missing.unshift("ROOMS_RAILWAY_API_TOKEN (or RAILWAY_API_TOKEN)");
  if (missing.length) return { client: null, missing };
  const port = Number.parseInt(env.ROOMS_RAILWAY_TARGET_PORT ?? "", 10);
  return {
    client: new RailwayClient({
      token: token!,
      projectId: env.ROOMS_RAILWAY_PROJECT_ID!.trim(),
      serviceId: env.ROOMS_RAILWAY_SERVICE_ID!.trim(),
      environmentId: env.ROOMS_RAILWAY_ENVIRONMENT_ID!.trim(),
      targetPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : ROOMS_RAILWAY_DEFAULT_PORT,
      fetch: fetcher,
    }),
    missing: [],
  };
}

export type RoomDomainRow = {
  id: string;
  brandId: string;
  hostname: string;
  railwayDomainId: string | null;
  records: DnsRecord[];
  status: DomainStatus;
  error: string | null;
  lastCheckedAt: Date | null;
  verifiedAt: Date | null;
};

function toRow(row: {
  id: string;
  brandId: string;
  hostname: string;
  railwayDomainId: string | null;
  dnsRecords: unknown;
  status: string;
  error: string | null;
  lastCheckedAt: Date | null;
  verifiedAt: Date | null;
}): RoomDomainRow {
  return { ...row, records: parseStoredRecords(row.dnsRecords), status: row.status as DomainStatus };
}

const SELECT = { id: true, brandId: true, hostname: true, railwayDomainId: true, dnsRecords: true, status: true, error: true, lastCheckedAt: true, verifiedAt: true } as const;

/** The brand's room domain (pending or live), or null. */
export async function roomDomainFor(organizationId: string, brandId: string): Promise<RoomDomainRow | null> {
  const row = await tenantDb(organizationId).roomsBrandDomain.findFirst({ where: { brandId }, select: SELECT });
  return row ? toRow(row) : null;
}

/**
 * Is this hostname already used: by another brand's room domain or by a PubCommand custom domain
 * (any organization)? Another brand of the same organization is told how to share it instead.
 */
async function hostnameInUse(hostname: string, brandId: string, organizationId: string): Promise<string | null> {
  const rows = await rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return tx.$queryRaw<{ kind: string }[]>`
      SELECT CASE WHEN organization_id = ${organizationId}::uuid THEN 'sibling' ELSE 'rooms' END AS kind FROM rooms_brand_domains WHERE hostname = ${hostname} AND brand_id <> ${brandId}::uuid
      UNION ALL
      SELECT 'site' AS kind FROM custom_domains WHERE hostname = ${hostname}
      LIMIT 1`;
  });
  const kind = rows[0]?.kind;
  if (kind === "sibling") return "Another brand of this organization is still connecting that domain. Once it works there, connect it here to share it.";
  if (kind === "rooms") return "Another brand's rooms already use that domain.";
  if (kind === "site") return "That domain is connected to a PubCommand site (Settings → Domains). Use a different name, like live.yourbrand.com.";
  return null;
}

export type ConnectRoomDomainInput = {
  organizationId: string;
  brandId: string;
  actorId: string;
  input: string;
  rootDomain: string;
  /** Hosts that cannot be a brand's own domain: the default address and ROOMS_PUBLIC_URL's host. */
  reservedHosts: string[];
  /** Hosts other brands already use in Webinar Rooms. */
  takenHosts: string[];
};

export type ConnectRoomDomainResult = { ok: true; hostname: string; railway: "auto" | "manual"; warning: string | null } | { ok: false; error: string };

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

/** Saves the brand's new room domain and adds it to the Webinar Rooms Railway service when possible. */
export async function connectRoomDomain(railway: RailwayClient | null, input: ConnectRoomDomainInput): Promise<ConnectRoomDomainResult> {
  const hostname = cleanRoomHost(input.input);
  if (!hostname) return { ok: false, error: "Type a domain name like live.yourbrand.com." };
  if (isPlatformHost(hostname, input.rootDomain)) return { ok: false, error: "That is a PubCommand address. Type your own domain, like live.yourbrand.com." };
  if (input.reservedHosts.includes(hostname)) return { ok: false, error: "Rooms already use that address. Type your own domain, like live.yourbrand.com." };
  if (input.takenHosts.includes(hostname)) return { ok: false, error: "Another brand's rooms already use that domain." };
  const db = tenantDb(input.organizationId);
  const existing = await db.roomsBrandDomain.findFirst({ where: { brandId: input.brandId }, select: { hostname: true } });
  if (existing) return { ok: false, error: `${existing.hostname} is already set up for this brand. Remove it first to use another domain.` };
  const inUse = await hostnameInUse(hostname, input.brandId, input.organizationId);
  if (inUse) return { ok: false, error: inUse };

  let railwayDomainId: string | null = null;
  let records: DnsRecord[] = [];
  let status: DomainStatus = "PENDING_DNS";
  let warning: string | null = null;
  if (railway) {
    try {
      const available = await railway.isAvailable(hostname);
      if (!available.available) throw new Error(available.message || `${hostname} is already used on Railway.`);
      const domain = await railway.createDomain(hostname);
      railwayDomainId = domain.id;
      records = recordsFromRailway(hostname, domain.status);
      status = statusFromRailway(domain.status).status;
    } catch (error) {
      warning = `PubCommand could not add the domain to the Webinar Rooms service on Railway (${message(error)}). A platform admin must add it by hand.`;
    }
  }
  try {
    await db.roomsBrandDomain.create({
      data: {
        organizationId: input.organizationId,
        brandId: input.brandId,
        hostname,
        railwayDomainId,
        dnsRecords: records as unknown as Prisma.InputJsonValue,
        status,
        error: warning,
        lastCheckedAt: railwayDomainId ? new Date() : null,
        createdById: input.actorId,
      },
    });
  } catch (error) {
    if (railway && railwayDomainId) await railway.deleteDomain(railwayDomainId).catch(() => undefined);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, error: "That domain is already set up for a brand." };
    throw error;
  }
  return { ok: true, hostname, railway: railwayDomainId ? "auto" : "manual", warning };
}

/** A platform admin added the domain in Railway by hand: store the CNAME target Railway shows, so the page can show it. */
export async function saveManualTarget(organizationId: string, brandId: string, targetInput: string): Promise<{ ok: true; target: string } | { ok: false; error: string }> {
  const target = cleanRoomHost(targetInput.replace(/\.$/, ""));
  if (!target) return { ok: false, error: "Type the CNAME target Railway shows, like abc123.up.railway.app." };
  const db = tenantDb(organizationId);
  const row = await db.roomsBrandDomain.findFirst({ where: { brandId }, select: { hostname: true, railwayDomainId: true } });
  if (!row) return { ok: false, error: "Add a domain first." };
  if (row.railwayDomainId) return { ok: false, error: "Railway already gave the records for this domain." };
  const records = [cnameRecord(row.hostname, target, false)];
  await db.roomsBrandDomain.updateMany({ where: { brandId }, data: { dnsRecords: records as unknown as Prisma.InputJsonValue } });
  return { ok: true, target };
}

export function cnameRecord(hostname: string, target: string, ok: boolean): DnsRecord {
  return { type: "CNAME", fqdn: hostname, name: relativeName(hostname, apexOf(hostname)), value: target, purpose: "traffic", ok };
}

/** The CNAME target to show ("<host> → <target>"): Railway's traffic record, else the one typed in. */
export function cnameTarget(records: DnsRecord[]): string | null {
  return records.find((r) => r.type === "CNAME" && r.purpose === "traffic")?.value ?? null;
}

// Checks ----------------------------------------------------------------------------------------

export type CheckDeps = {
  railway: RailwayClient | null;
  fetch?: Fetch;
  resolveCname?: (host: string) => Promise<string[]>;
  lookupAll?: (host: string) => Promise<{ address: string }[]>;
};

/** Private, loopback and link-local addresses: never probed (the probe must not reach internal services). */
export function isPrivateAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a, b] = address.split(".").map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (kind === 6) {
    const v = address.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
  }
  return true;
}

/** Does https://<host> answer as Webinar Rooms? Its bot API says 401 {"error":"unauthorized"} without a key. */
export async function answersAsRooms(host: string, deps: Pick<CheckDeps, "fetch" | "lookupAll">): Promise<{ ok: boolean; reason: string | null }> {
  try {
    const addresses = await (deps.lookupAll ?? ((h: string) => lookup(h, { all: true })))(host);
    if (!addresses.length) return { ok: false, reason: "The domain does not resolve yet." };
    if (addresses.some((a) => isPrivateAddress(a.address))) return { ok: false, reason: "The domain points at a private address." };
  } catch {
    return { ok: false, reason: "The domain does not resolve yet." };
  }
  try {
    const res = await (deps.fetch ?? fetch)(`https://${host}/live/api/bot/channels`, { method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8_000) });
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    if (res.status === 401 && body?.error === "unauthorized") return { ok: true, reason: null };
    return { ok: false, reason: "The domain answers, but not as Live Rooms yet. Check the CNAME record." };
  } catch {
    return { ok: false, reason: "The domain has no working HTTPS certificate yet." };
  }
}

/** What DNS says for the name: whether its CNAME points at the target. */
export async function cnamePointsAt(host: string, target: string | null, deps: Pick<CheckDeps, "resolveCname">): Promise<boolean | null> {
  if (!target) return null;
  try {
    const names = await (deps.resolveCname ?? resolveCname)(host);
    const want = target.toLowerCase().replace(/\.$/, "");
    return names.some((n) => n.toLowerCase().replace(/\.$/, "") === want);
  } catch {
    return false;
  }
}

export type CheckRoomDomainResult =
  | { ok: true; hostname: string; verified: boolean; status: DomainStatus; detail: string | null; firstVerified: boolean }
  | { ok: false; error: string };

/**
 * Re-checks the brand's room domain: Railway's status (if registered there), the CNAME, and the
 * HTTPS probe. Saves the result. `verified` = the domain answered as Webinar Rooms over HTTPS.
 */
export async function checkRoomDomain(deps: CheckDeps, organizationId: string, brandId: string): Promise<CheckRoomDomainResult> {
  const db = tenantDb(organizationId);
  const found = await db.roomsBrandDomain.findFirst({ where: { brandId }, select: SELECT });
  if (!found) return { ok: false, error: "Add a domain first." };
  const row = toRow(found);
  let records = row.records;
  let railwayStatus: DomainStatus | null = null;
  let detail: string | null = null;
  if (row.railwayDomainId && deps.railway) {
    try {
      const domain = await deps.railway.getDomain(row.railwayDomainId);
      records = recordsFromRailway(row.hostname, domain.status);
      const decision = statusFromRailway(domain.status);
      railwayStatus = decision.status;
      detail = decision.error;
    } catch (error) {
      detail = `Railway could not be read: ${message(error)}`;
    }
  } else {
    const target = cnameTarget(records);
    const pointed = await cnamePointsAt(row.hostname, target, deps);
    if (target && pointed !== null) records = records.map((r) => (r.type === "CNAME" && r.purpose === "traffic" ? { ...r, ok: pointed } : r));
  }
  const probe = await answersAsRooms(row.hostname, deps);
  const verified = probe.ok;
  const status: DomainStatus = verified ? "ACTIVE" : railwayStatus === "ERROR" ? "ERROR" : railwayStatus === "VERIFYING" ? "VERIFYING" : records.some((r) => r.purpose === "traffic" && r.ok) ? "VERIFYING" : "PENDING_DNS";
  if (!verified) detail = detail ?? probe.reason;
  const now = new Date();
  const firstVerified = verified && !row.verifiedAt;
  await db.roomsBrandDomain.updateMany({
    where: { brandId },
    data: {
      dnsRecords: records as unknown as Prisma.InputJsonValue,
      status,
      error: verified ? null : detail,
      lastCheckedAt: now,
      ...(firstVerified ? { verifiedAt: now } : {}),
    },
  });
  return { ok: true, hostname: row.hostname, verified, status, detail: verified ? null : detail, firstVerified };
}

/** Marks a verified domain as not yet handed to Rooms again (Rooms refused it), so the next check retries. */
export async function clearVerified(organizationId: string, brandId: string, error: string): Promise<void> {
  await tenantDb(organizationId).roomsBrandDomain.updateMany({ where: { brandId }, data: { verifiedAt: null, error } });
}

/** Removes the brand's room domain: from the Webinar Rooms Railway service (best effort) and from PubCommand. */
export async function removeRoomDomain(railway: RailwayClient | null, organizationId: string, brandId: string): Promise<{ hostname: string | null; railwayNote: string | null }> {
  const db = tenantDb(organizationId);
  const row = await db.roomsBrandDomain.findFirst({ where: { brandId }, select: { hostname: true, railwayDomainId: true } });
  if (!row) return { hostname: null, railwayNote: null };
  let railwayNote: string | null = null;
  if (row.railwayDomainId) {
    if (!railway) railwayNote = `Remove ${row.hostname} from the Webinar Rooms service in Railway by hand.`;
    else {
      try {
        await railway.deleteDomain(row.railwayDomainId);
      } catch (error) {
        if (!/not found|does not exist/i.test(message(error))) railwayNote = `Railway did not remove ${row.hostname} (${message(error)}). Remove it from the Webinar Rooms service by hand.`;
      }
    }
  } else {
    railwayNote = `If ${row.hostname} was added to the Webinar Rooms service in Railway by hand, a platform admin can remove it there.`;
  }
  await db.roomsBrandDomain.deleteMany({ where: { brandId } });
  return { hostname: row.hostname, railwayNote };
}
