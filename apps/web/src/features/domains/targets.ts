/**
 * "Things a custom domain can point at." Each public app contributes a provider
 * that lists the organization's public pages it owns. Settings → Domains shows
 * them grouped by provider, and always also accepts a raw path (validated by
 * `normalizeTargetPath`), so a page type without a provider is still reachable.
 *
 * Providers:
 *   forms     /f/<slug>      published (OPEN) forms — implemented
 *   funnels   /l/<slug>      published launch funnels
 *   miniblogs /b/<slug>      live Mini-Blogs (old /t/<slug> paths still work)
 *   websites  /w/<slug>      live Websites (public site; /my is its members area)
 *   rooms     /live          a brand's Live Rooms (one choice per brand: value `rooms:<brandId>`).
 *                            When the domain is Active it becomes that brand's room address in
 *                            Webinar Rooms (features/rooms/domain-hosts.ts).
 *
 * To add a provider: implement `TargetProvider.list` with `tenantDb(orgId)`
 * (only published/public rows, not soft-deleted), give each target the exact
 * path its public page answers on under the org host, and add it to
 * `TARGET_PROVIDERS`. Paths must start with a prefix in
 * `TARGET_PREFIXES` (modules/settings/domains/routing.ts); the middleware
 * already rewrites `/l/…`, `/b/…` and `/t/…` on custom hosts.
 */

import { tenantDb } from "@pubcommand/db";
import { ROOMS_TARGET_PATH } from "../../../../../modules/settings/domains/routing";
export { ROOMS_TARGET_PATH };
import { roomsConfig } from "../rooms/client";

/** `value` is what the picker posts when it is not the path (Live Rooms: `rooms:<brandId>`). */
export type DomainTarget = { id: string; label: string; path: string; detail?: string; value?: string };

/** The picker value of a brand's Live Rooms. */
export function roomsTargetValue(brandId: string): string {
  return `rooms:${brandId}`;
}

const ROOMS_VALUE = /^rooms:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** The brand id of a Live Rooms picker value, or null. */
export function roomsTargetBrand(value: string): string | null {
  return ROOMS_VALUE.exec(value.trim())?.[1]?.toLowerCase() ?? null;
}

export type TargetProvider = {
  id: string;
  label: string;
  /** Path prefix this provider's targets live under, e.g. "/f/". */
  prefix: string;
  list(organizationId: string): Promise<DomainTarget[]>;
};

export const formsTargets: TargetProvider = {
  id: "forms",
  label: "Forms",
  prefix: "/f/",
  async list(organizationId) {
    const forms = await tenantDb(organizationId).form.findMany({
      where: { status: "OPEN", deletedAt: null },
      orderBy: { title: "asc" },
      select: { id: true, title: true, slug: true },
      take: 200,
    });
    return forms.map((form) => ({ id: `form:${form.id}`, label: form.title, path: `/f/${form.slug}`, detail: `/f/${form.slug}` }));
  },
};

export const funnelTargets: TargetProvider = {
  id: "funnels",
  label: "Launch funnels",
  prefix: "/l/",
  async list(organizationId) {
    const rows = await tenantDb(organizationId).funnel.findMany({
      where: { status: "published", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
      take: 200,
    });
    return rows.map((row) => ({ id: `funnel:${row.id}`, label: row.name, path: `/l/${row.slug}`, detail: `/l/${row.slug}` }));
  },
};

export const miniBlogTargets: TargetProvider = {
  id: "miniblogs",
  label: "Mini-Blogs",
  prefix: "/b/",
  async list(organizationId) {
    const rows = await tenantDb(organizationId).textSite.findMany({
      where: { status: "live", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
      take: 200,
    });
    return rows.map((row) => ({ id: `miniblog:${row.id}`, label: row.name, path: `/b/${row.slug}`, detail: `/b/${row.slug}` }));
  },
};

export const websiteTargets: TargetProvider = {
  id: "websites",
  label: "Websites",
  prefix: "/w/",
  async list(organizationId) {
    const rows = await tenantDb(organizationId).webSite.findMany({
      where: { status: "live", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
      take: 200,
    });
    return rows.flatMap((row) => [
      { id: `website:${row.id}`, label: row.name, path: `/w/${row.slug}`, detail: `/w/${row.slug}` },
      { id: `website-members:${row.id}`, label: `${row.name} (members area)`, path: `/w/${row.slug}/my`, detail: `/w/${row.slug}/my` },
    ]);
  },
};

export const roomsTargets: TargetProvider = {
  id: "rooms",
  label: "Live Rooms",
  prefix: ROOMS_TARGET_PATH,
  async list(organizationId) {
    if (!roomsConfig()) return [];
    const brands = await tenantDb(organizationId).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true }, take: 200 });
    return brands.map((brand) => ({
      id: `rooms:${brand.id}`,
      label: `${brand.name}'s rooms`,
      path: ROOMS_TARGET_PATH,
      detail: ROOMS_TARGET_PATH,
      value: roomsTargetValue(brand.id),
    }));
  },
};

export const TARGET_PROVIDERS: TargetProvider[] = [websiteTargets, formsTargets, funnelTargets, miniBlogTargets, roomsTargets];

export type TargetGroup = { id: string; label: string; targets: DomainTarget[]; error?: string };

/** Every provider's targets. One failing provider never hides the others. */
export async function listDomainTargets(organizationId: string, providers = TARGET_PROVIDERS): Promise<TargetGroup[]> {
  return Promise.all(
    providers.map(async (provider) => {
      try {
        return { id: provider.id, label: provider.label, targets: await provider.list(organizationId) };
      } catch (error) {
        return { id: provider.id, label: provider.label, targets: [], error: error instanceof Error ? error.message : "Could not load" };
      }
    }),
  );
}

/** The label of a chosen path or picker value, if a provider knows it ("Forms: Reader survey"). */
export function labelForPath(groups: TargetGroup[], path: string): string | null {
  for (const group of groups) {
    const target = group.targets.find((item) => (item.value ?? item.path) === path);
    if (target) return `${group.label}: ${target.label}`;
  }
  return null;
}
