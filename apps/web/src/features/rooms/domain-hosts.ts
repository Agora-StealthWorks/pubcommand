import { appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { ROOMS_TARGET_PATH } from "../../../../../modules/settings/domains/routing";
import { brandHostMap, brandHostOf, forgetBrandHosts, hostOf, orgRoomsHost } from "./brand-host";
import { roomsClient, roomsConfig, type RoomsClient } from "./client";

/**
 * Custom domains pointed at Live Rooms (Settings → Domains, target `/live`) become the brand's
 * room address in Webinar Rooms. Server only. Called by the domain service
 * (features/domains/service.ts) whenever a domain is connected, checked (the page, "Check now",
 * "Check all" and the /api/domains/recheck job), re-targeted or removed:
 *
 * - The brand has an Active Live Rooms domain → that host is stored for the brand.
 * - It has none and the brand's stored host is a domain that just stopped (removed, re-targeted,
 *   moved to another brand, or no longer Active) → the organization address `<org slug>.<root>`.
 * - ROOMS_PUBLIC_URL's host (Free Market Society's watch.freemarketsociety.org) is never replaced
 *   here: a brand on it moves only by "Use the PubCommand address" on Room address.
 *
 * Best effort: Webinar Rooms down or too old never fails the domain change; the next check retries.
 * Each write is audited (targetType `brand_host`).
 */

export type BrandHostSync = { changed: boolean; host: string | null; reason: string };

type Deps = { api?: Pick<RoomsClient, "brandHosts" | "setBrandHost" | "config">; rootDomain?: string };

async function orgSlug(organizationId: string): Promise<string | null> {
  const org = await rawPrisma().organization.findUnique({ where: { id: organizationId }, select: { slug: true, deletedAt: true } });
  return org && !org.deletedAt ? org.slug : null;
}

export async function syncBrandRoomsHost(
  input: { organizationId: string; brandId: string; actorId: string | null; via: string; dropped?: string[] },
  deps: Deps = {},
): Promise<BrandHostSync> {
  const config = deps.api?.config ?? roomsConfig();
  if (!config) return { changed: false, host: null, reason: "rooms_off" };
  try {
    const api = deps.api ?? roomsClient(`pubcommand:${input.actorId ?? input.via}`, config);
    const map = await brandHostMap(api);
    if (!map.supported) return { changed: false, host: null, reason: "unsupported" };
    const current = brandHostOf(map, input.brandId);
    const publicHost = hostOf(config.publicUrl);
    if (current && current === publicHost) return { changed: false, host: current, reason: "public_host_kept" };

    const db = tenantDb(input.organizationId);
    const live = await db.customDomain.findFirst({
      where: { brandId: input.brandId, targetPath: ROOMS_TARGET_PATH, status: "ACTIVE", redirectToHost: null },
      orderBy: { createdAt: "asc" },
      select: { hostname: true },
    });
    let next: string | null = null;
    let action = "";
    if (live) {
      next = live.hostname;
      action = "rooms.brand_host.domain_active";
    } else if (current) {
      const stopped =
        (input.dropped ?? []).includes(current) ||
        (await db.customDomain.count({ where: { hostname: current } })) > 0;
      if (!stopped) return { changed: false, host: current, reason: "kept" };
      const slug = await orgSlug(input.organizationId);
      next = slug ? orgRoomsHost(slug, deps.rootDomain ?? process.env.ROOT_DOMAIN ?? "") : null;
      action = "rooms.brand_host.domain_stopped";
    }
    if (!next || next === current) return { changed: false, host: current, reason: "unchanged" };
    await api.setBrandHost(input.brandId, next);
    forgetBrandHosts();
    await appendOrgAudit(input.organizationId, {
      actorId: input.actorId,
      action,
      targetType: "brand_host",
      targetId: input.brandId,
      metadata: { brandId: input.brandId, app: "rooms", host: next, from: current, via: input.via },
    });
    return { changed: true, host: next, reason: action };
  } catch (error) {
    console.error("[rooms] could not update the room address after a domain change", input.brandId, error instanceof Error ? error.message : error);
    return { changed: false, host: null, reason: "failed" };
  }
}

/** Runs `syncBrandRoomsHost` for each brand a domain change touched (no brand: nothing to do). */
export async function syncRoomsHostsAfterDomainChange(
  organizationId: string,
  brands: (string | null | undefined)[],
  options: { actorId?: string | null; via: string; dropped?: string[] },
): Promise<void> {
  const unique = [...new Set(brands.filter((id): id is string => !!id))];
  for (const brandId of unique) {
    await syncBrandRoomsHost({ organizationId, brandId, actorId: options.actorId ?? null, via: options.via, dropped: options.dropped });
  }
}
