import { can } from "@pubcommand/core";
import { loadPromo } from "@/features/promos/data";
import { transcriptDocx, transcriptParts } from "@/features/promos/transcript-docx";
import { loadPromoModelView } from "@/features/promo-model/view";
import { getOrgContext } from "@/lib/org";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { promoScope } from "@/features/promos/record-scope";

/** The promo's transcript (its copy) as a Word document, with the headline block on top. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; promoId: string }> }) {
  const { slug, promoId } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !ctx.brand || !ctx.subject.entitledModuleIds.includes("promo-studio") || !can(ctx.subject, "promo.read", ctx.scope)) {
    return new Response("Not found", { status: 404 });
  }
  // The console downloads any organization's promo (read in its owning organization and brand).
  const scope = await promoScope(ctx, promoId);
  if (!scope) return new Response("Not found", { status: 404 });
  const loaded = await loadPromo(scope.organizationId, scope.brandId, promoId, { console: ctx.resolved.slug === CONSOLE_ORG_SLUG });
  if (!loaded) return new Response("Not found", { status: 404 });
  const { promo } = loaded;
  if (!promo.sourceText.trim()) return new Response("This promo has no transcript (a scanned file: download the original instead).", { status: 404 });
  const view = await loadPromoModelView(scope.organizationId, scope.brandId, promoId);
  const { headline, body } = transcriptParts(promo.sourceText, view?.headline ?? null);
  const publication = view?.registry?.publication;
  const buffer = await transcriptDocx({
    title: promo.title,
    headline,
    details: [
      { label: "Publisher", value: view?.registry?.publisher?.name ?? null },
      { label: "Publication", value: publication ? (publication.code ? `${publication.code} · ${publication.name}` : publication.name) : null },
      { label: "Creative code", value: view?.creativeCode ?? null },
    ],
    body,
  });
  const base = promo.title.replace(/[^\w\- ]+/g, "").trim() || "promo";
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${base} - transcript.docx`)}`,
      "cache-control": "private, no-store",
    },
  });
}
