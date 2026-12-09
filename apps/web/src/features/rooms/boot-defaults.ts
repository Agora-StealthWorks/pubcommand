import { appendOrgAudit, rawPrisma, type Prisma } from "@pubcommand/db";
import { ROOMS_TARGET_PATH } from "../../../../../modules/settings/domains/routing";
import { brandHostMap, brandHostOf, forgetBrandHosts, hostOf, orgRoomsHost } from "./brand-host";
import { roomsClient, roomsConfig, type RoomsClient } from "./client";

/**
 * Boot step: every brand without a room address in Webinar Rooms gets one, so nobody has to press
 * a button. Runs on every boot (apps/web/src/instrumentation.ts) and is safe to run again: a brand
 * that already has a stored host is never touched, so once every brand has one it does nothing.
 *
 * FMS safety (Free Market Society's rooms are live on watch.freemarketsociety.org, ROOMS_PUBLIC_URL):
 * 1. The Free Market Society brand is found by name: the organization brand (`brands.name`) or its
 *    Publications registry brand (`ispy_brands.name`, through `linked_brand_id`) called
 *    "Free Market Society", ignoring case. Exactly one brand must match. None or several: the
 *    whole step is skipped with a warning, and no brand is changed.
 * 2. Its host (ROOMS_PUBLIC_URL's host) is saved FIRST. If that fails, nothing else is saved.
 * 3. Only then does every other brand without a host get the organization address
 *    `<org slug>.<root>` (or its Active Live Rooms custom domain, Settings → Domains).
 * Webinar Rooms unreachable or too old (404): skipped quietly; the next boot tries again.
 * Each brand saved is audited (targetType `brand_host`, via "boot").
 */

export const FMS_BRAND_NAME = "Free Market Society";

export type BootBrand = { id: string; organizationId: string; orgSlug: string };

export type BootDeps = {
  api?: Pick<RoomsClient, "brandHosts" | "setBrandHost" | "config">;
  rootDomain?: string;
  /** Brands whose own or registry name is "Free Market Society" (ids of organization brands). */
  fmsBrandIds?: () => Promise<string[]>;
  /** Every brand of every live organization. */
  brands?: () => Promise<BootBrand[]>;
  /** Active Live Rooms custom domains by brand id. */
  roomDomains?: () => Promise<Map<string, string>>;
  audit?: (organizationId: string, brandId: string, host: string, fms: boolean) => Promise<void>;
  log?: Pick<Console, "warn" | "log">;
};

export type BootResult =
  | { ran: false; reason: "rooms_off" | "no_root" | "no_public_host" | "unsupported" | "fms_not_found" | "fms_ambiguous" | "fms_failed" }
  | { ran: true; saved: number; failed: number };

async function bypass<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return run(tx);
  });
}

async function findFmsBrandIds(): Promise<string[]> {
  const rows = await bypass((tx) =>
    tx.$queryRaw<{ id: string }[]>`
      SELECT b.id::text AS id FROM brands b JOIN organizations o ON o.id = b.organization_id
      WHERE o.deleted_at IS NULL AND lower(trim(b.name)) = lower(${FMS_BRAND_NAME})
      UNION
      SELECT b.id::text AS id FROM ispy_brands ib JOIN brands b ON b.id = ib.linked_brand_id JOIN organizations o ON o.id = b.organization_id
      WHERE ib.deleted_at IS NULL AND o.deleted_at IS NULL AND lower(trim(ib.name)) = lower(${FMS_BRAND_NAME})`,
  );
  return [...new Set(rows.map((row) => row.id))];
}

async function allBrands(): Promise<BootBrand[]> {
  const rows = await bypass((tx) =>
    tx.$queryRaw<{ id: string; organization_id: string; slug: string }[]>`
      SELECT b.id::text AS id, b.organization_id::text AS organization_id, o.slug FROM brands b JOIN organizations o ON o.id = b.organization_id
      WHERE o.deleted_at IS NULL ORDER BY b.created_at`,
  );
  return rows.map((row) => ({ id: row.id, organizationId: row.organization_id, orgSlug: row.slug }));
}

async function activeRoomDomains(): Promise<Map<string, string>> {
  const rows = await bypass((tx) =>
    tx.$queryRaw<{ brand_id: string; hostname: string }[]>`
      SELECT brand_id::text AS brand_id, hostname FROM custom_domains
      WHERE brand_id IS NOT NULL AND target_path = ${ROOMS_TARGET_PATH} AND status = 'ACTIVE' AND redirect_to_host IS NULL
      ORDER BY created_at`,
  );
  const out = new Map<string, string>();
  for (const row of rows) if (!out.has(row.brand_id)) out.set(row.brand_id, row.hostname);
  return out;
}

async function auditBoot(organizationId: string, brandId: string, host: string, fms: boolean): Promise<void> {
  await appendOrgAudit(organizationId, {
    actorId: null,
    action: fms ? "rooms.brand_host.kept" : "rooms.brand_host.org_default",
    targetType: "brand_host",
    targetId: brandId,
    metadata: { brandId, app: "rooms", host, via: "boot", automatic: true, ...(fms ? { freeMarketSociety: true } : {}) },
  });
}

export async function applyDefaultRoomAddresses(deps: BootDeps = {}): Promise<BootResult> {
  const log = deps.log ?? console;
  const config = deps.api?.config ?? roomsConfig();
  if (!config) return { ran: false, reason: "rooms_off" };
  const rootDomain = deps.rootDomain ?? process.env.ROOT_DOMAIN ?? "";
  if (!orgRoomsHost("x", rootDomain)) return { ran: false, reason: "no_root" };
  const publicHost = hostOf(config.publicUrl);
  if (!publicHost) {
    log.warn("[rooms] default room addresses skipped: ROOMS_PUBLIC_URL has no host");
    return { ran: false, reason: "no_public_host" };
  }

  const fms = await (deps.fmsBrandIds ?? findFmsBrandIds)();
  if (fms.length !== 1) {
    log.warn(`[rooms] default room addresses skipped: ${fms.length} brands are called "${FMS_BRAND_NAME}" (need exactly one). No brand was changed.`);
    return { ran: false, reason: fms.length ? "fms_ambiguous" : "fms_not_found" };
  }
  const fmsId = fms[0]!;

  const api = deps.api ?? roomsClient("pubcommand:boot", config);
  forgetBrandHosts();
  const map = await brandHostMap(api);
  // Webinar Rooms down or without brand addresses: try again next boot.
  if (!map.supported) return { ran: false, reason: "unsupported" };

  const brands = await (deps.brands ?? allBrands)();
  const fmsBrand = brands.find((brand) => brand.id === fmsId);
  if (!fmsBrand) {
    log.warn(`[rooms] default room addresses skipped: the "${FMS_BRAND_NAME}" brand was not found among live organizations' brands.`);
    return { ran: false, reason: "fms_not_found" };
  }
  const audit = deps.audit ?? auditBoot;

  // 1. Free Market Society first: keep its rooms where they are live.
  if (!brandHostOf(map, fmsId)) {
    try {
      await api.setBrandHost(fmsId, publicHost);
      await audit(fmsBrand.organizationId, fmsId, publicHost, true);
    } catch (error) {
      log.warn(`[rooms] default room addresses skipped: saving ${FMS_BRAND_NAME}'s address failed (${error instanceof Error ? error.message : String(error)}). No other brand was changed.`);
      forgetBrandHosts();
      return { ran: false, reason: "fms_failed" };
    }
  }

  // 2. Every other brand without an address.
  const domains = await (deps.roomDomains ?? activeRoomDomains)();
  let saved = brandHostOf(map, fmsId) ? 0 : 1;
  let failed = 0;
  for (const brand of brands) {
    if (brand.id === fmsId || brandHostOf(map, brand.id)) continue;
    const host = domains.get(brand.id) ?? orgRoomsHost(brand.orgSlug, rootDomain);
    if (!host) continue;
    try {
      await api.setBrandHost(brand.id, host);
      await audit(brand.organizationId, brand.id, host, false);
      saved += 1;
    } catch (error) {
      failed += 1;
      log.warn(`[rooms] could not save the room address of brand ${brand.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  forgetBrandHosts();
  if (saved || failed) log.log(`[rooms] default room addresses: ${saved} saved, ${failed} failed`);
  return { ran: true, saved, failed };
}
