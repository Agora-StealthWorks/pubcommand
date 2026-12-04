import { UUID } from "@/features/calendar/context";
import { draftViewer } from "@/features/promo-projects/draft-viewer";
import { loadDraftFile } from "@/features/promo-projects/drafts";

/**
 * Download a draft's uploaded file (Word or PDF). Only for people who may read the project's drafts
 * (features/promo-projects/draft-access.ts); everyone else gets 404, as if there were no file.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; projectId: string; draftId: string }> }) {
  const { slug, projectId, draftId } = await params;
  if (!UUID.test(projectId) || !UUID.test(draftId)) return new Response("Not found", { status: 404 });
  const viewer = await draftViewer(slug, projectId);
  if (!viewer || !viewer.access) return new Response("Not found", { status: 404 });
  const file = await loadDraftFile(viewer.ctx.resolved.id, projectId, draftId);
  if (!file) return new Response("Not found", { status: 404 });
  const name = file.filename.replace(/[^\w .()-]+/g, "_").slice(0, 150) || "draft";
  return new Response(Buffer.from(file.data), {
    headers: {
      "content-type": file.mimeType || "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
