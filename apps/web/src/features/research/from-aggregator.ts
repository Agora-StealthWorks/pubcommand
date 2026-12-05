import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { canEdit, projectFor, type ResearchViewer } from "./context";
import { createResearchWithLinks } from "./links";
import { runExtraction } from "./server";

type SentArticle = { id: string; title: string; url: string | null; fullText: string; bigIdea: string; author: string | null };

/**
 * Content Aggregator → Research Extractor: each article becomes a research source from the text the aggregator already
 * stored (no second fetch, so articles read with a saved website login still work), then the usual extraction runs.
 * `target` is an existing project the person may edit, or empty to make a new one (a Promo project needs its promo
 * project record, like the Research Extractor's own create form).
 */
export async function sendArticlesToResearch(
  viewer: ResearchViewer,
  input: {
    target: string;
    newProject: { name: string; kind: "PROMO" | "EDITORIAL"; promoProjectId: string | null };
    feedId: string;
    articles: SentArticle[];
  },
): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  if (!input.articles.length) return { ok: false, error: "Those articles are not ready yet." };
  let projectId: string;
  if (input.target) {
    const found = await projectFor(viewer, input.target);
    if (!found || !canEdit(found.access)) return { ok: false, error: "You cannot add sources to that Research Extractor project." };
    projectId = found.project.id;
  } else {
    const created = await createResearchWithLinks(
      viewer,
      { name: input.newProject.name.slice(0, 160), description: "", kind: input.newProject.kind, feedId: input.feedId },
      { promoProjectId: input.newProject.promoProjectId ?? undefined },
    );
    if (!created.ok) return created;
    projectId = created.id;
  }
  const db = tenantDb(viewer.organizationId);
  for (const article of input.articles) {
    const body = [article.bigIdea ? `Big idea: ${article.bigIdea}` : "", article.author ? `By ${article.author}` : "", article.fullText].filter(Boolean).join("\n\n");
    const source = await db.researchSource.create({
      data: {
        organizationId: viewer.organizationId,
        projectId,
        kind: article.url ? "url" : "text",
        inputType: "text",
        title: article.title.slice(0, 300),
        sourceRef: article.url,
        rawText: body,
        readVia: "aggregator",
        status: "QUEUED",
        createdById: viewer.actorId,
      },
      select: { id: true },
    });
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "research.source.added", targetType: "research_project", targetId: projectId, metadata: { sourceId: source.id, kind: "aggregator" } });
    after(() => runExtraction({ organizationId: viewer.organizationId, projectId, brand: viewer.brand, actorId: viewer.actorId, sourceId: source.id }));
  }
  await db.researchProject.updateMany({ where: { id: projectId }, data: { updatedAt: new Date() } });
  return { ok: true, projectId };
}
