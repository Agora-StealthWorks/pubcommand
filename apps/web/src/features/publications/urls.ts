import { buildSiteUrl } from "@pubcommand/core";
import { rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { currentRequest } from "@/lib/request";
import { promoHref, type Ref } from "./records-core";

/** Links from the console's record pages into organization apps (their wiki, their promos). */
export async function recordLinks() {
  const request = await currentRequest();
  const orgUrl = (slug: string, path: string) => buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "org", slug }, pathname: path });
  return {
    orgUrl,
    promo: (p: { id: string; organization: { slug: string } | null; ownership: string }) => promoHref(p, CONSOLE_ORG_SLUG, orgUrl),
  };
}

export type RecordLinks = Awaited<ReturnType<typeof recordLinks>>;

/** Profile paths. */
export const recordPath = {
  publisher: (id: string) => `/publications/publishers/${id}`,
  brand: (id: string) => `/publications/brands/${id}`,
  publication: (id: string) => `/publications/publications/${id}`,
  guru: (id: string) => `/publications/gurus/${id}`,
};

export const refLabel = (r: Ref | null | undefined) => r?.name ?? "—";
