import { buildSiteUrl } from "@pubcommand/core";
import { entitledFromState, loadEntitlementStates, platformTx, rawPrisma } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { contentHash } from "../../../../../modules/support/render";
import { AGENTS_ONLY, PLATFORM_ADMIN, linksArticle, orgAppsArticle } from "../../../../../modules/support/platform-kb";
import { rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

type Generated = { slug: string; title: string; summary: string; body: string };
type Placement = { moduleId: string; category: string; audience: string; order: number };

/** An organization's own address, e.g. https://acme.pubcommand.com. */
export function organizationAddress(slug: string): string {
  const root = rootDomain();
  return buildSiteUrl({ rootDomain: root, requestHost: root, site: { kind: "org", slug }, pathname: "/" }).replace(/\/$/, "");
}

/** Writes a generated, read-only article; the content hash keeps an unchanged one from being written or pushed again. */
async function writeGenerated(article: Generated, place: Placement): Promise<"created" | "updated" | "unchanged"> {
  // The placement is part of the hash, so moving an article (e.g. to Agents only) is written too.
  const hash = contentHash(`${article.title}\n${article.summary}\n${article.body}\n${place.audience}|${place.category}|${place.moduleId}|${place.order}`);
  return platformTx(async (tx) => {
    const row = await tx.platformSupportArticle.findUnique({ where: { slug: article.slug }, select: { id: true, sourceHash: true, archivedAt: true } });
    const data = { title: article.title, summary: article.summary, body: article.body, ...place, sourcePath: "(generated)", sourceHash: hash, generated: true, archivedAt: null };
    if (!row) {
      await tx.platformSupportArticle.create({ data: { slug: article.slug, ...data } });
      return "created";
    }
    if (row.sourceHash === hash && !row.archivedAt) return "unchanged";
    await tx.platformSupportArticle.update({ where: { id: row.id }, data });
    return "updated";
  });
}

/**
 * The generated "Which apps each organization has" article: one combined article, audience
 * platform-admin, marked generated (read-only in the editor). Recomputed on every sync (boot,
 * nightly, Re-sync), before every ElevenLabs push and after app access changes, so it follows plan
 * changes, the console's per-organization app access and each organization's own app switches.
 * Each organization is listed with its own address. The links article is refreshed with it.
 */
export async function regenerateOrgAppsArticle(): Promise<"created" | "updated" | "unchanged"> {
  await regenerateLinksArticle().catch((error: unknown) => console.warn("[support] links article failed", error));
  const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } }, select: { id: true, name: true, slug: true }, orderBy: { name: "asc" }, take: 2000 });
  const states = await loadEntitlementStates(orgs.map((org) => org.id));
  const manifests = moduleRegistry.all().filter((manifest) => manifest.id !== "example");
  const article = orgAppsArticle(
    orgs.flatMap((org) => {
      const state = states.get(org.id);
      if (!state || state.deleted) return [];
      const entitled = new Set(entitledFromState(state));
      return [{ name: org.name, slug: org.slug, address: organizationAddress(org.slug), apps: manifests.filter((manifest) => entitled.has(manifest.planEntitlement)).map((manifest) => ({ id: manifest.id, name: manifest.name, description: manifest.description })) }];
    }),
  );
  return writeGenerated(article, { moduleId: "console", category: "Platform staff", audience: PLATFORM_ADMIN, order: 5 });
}

/**
 * The generated "How PubCommand links work" article (audience Agents only: support agents read it, people never see it as a page): the addresses and
 * the link to every app page, from the app manifests' menus. Support agents use it to send people
 * straight to the page that does what they asked.
 */
export async function regenerateLinksArticle(): Promise<"created" | "updated" | "unchanged"> {
  const apps = moduleRegistry
    .all()
    .filter((manifest) => manifest.id !== "example")
    .map((manifest) => ({ id: manifest.id, name: manifest.name, description: manifest.description, pages: manifest.nav.map((item) => ({ label: item.label, href: item.href })) }));
  return writeGenerated(linksArticle({ root: rootDomain(), apps }), { moduleId: "getting-help", category: "Getting started", audience: AGENTS_ONLY, order: 2 });
}
