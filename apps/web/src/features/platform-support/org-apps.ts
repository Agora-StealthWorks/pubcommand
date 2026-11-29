import { entitledFromState, loadEntitlementStates, platformTx, rawPrisma } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { contentHash } from "../../../../../modules/support/render";
import { ORG_APPS_SLUG, PLATFORM_ADMIN, orgAppsArticle } from "../../../../../modules/support/platform-kb";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * The generated "Which apps each organization has" article: one combined article, audience
 * platform-admin, marked generated (read-only in the editor). Recomputed on every sync (boot,
 * nightly, Re-sync) and before every ElevenLabs push, so it follows plan changes, the console's
 * per-organization app access and each organization's own app switches. The content hash keeps
 * an unchanged list from being written or pushed again.
 */
export async function regenerateOrgAppsArticle(): Promise<"created" | "updated" | "unchanged"> {
  const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } }, select: { id: true, name: true, slug: true }, orderBy: { name: "asc" }, take: 2000 });
  const states = await loadEntitlementStates(orgs.map((org) => org.id));
  const manifests = moduleRegistry.all().filter((manifest) => manifest.id !== "example");
  const article = orgAppsArticle(
    orgs.flatMap((org) => {
      const state = states.get(org.id);
      if (!state || state.deleted) return [];
      const entitled = new Set(entitledFromState(state));
      return [{ name: org.name, slug: org.slug, apps: manifests.filter((manifest) => entitled.has(manifest.planEntitlement)).map((manifest) => ({ id: manifest.id, name: manifest.name, description: manifest.description })) }];
    }),
  );
  const hash = contentHash(`${article.title}\n${article.summary}\n${article.body}`);
  return platformTx(async (tx) => {
    const row = await tx.platformSupportArticle.findUnique({ where: { slug: ORG_APPS_SLUG }, select: { id: true, sourceHash: true, archivedAt: true } });
    const data = { title: article.title, summary: article.summary, body: article.body, moduleId: "console", category: "Platform staff", audience: PLATFORM_ADMIN, order: 5, sourcePath: "(generated)", sourceHash: hash, generated: true, archivedAt: null };
    if (!row) {
      await tx.platformSupportArticle.create({ data: { slug: ORG_APPS_SLUG, ...data } });
      return "created";
    }
    if (row.sourceHash === hash && !row.archivedAt) return "unchanged";
    await tx.platformSupportArticle.update({ where: { id: row.id }, data });
    return "updated";
  });
}
