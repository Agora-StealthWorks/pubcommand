import { NOT_DRAFT_PROMO, appendOrgAudit, tenantDb } from "@pubcommand/db";
import { runPromoAnalysis } from "../promos/server";
import { handoffPromoLinkData, openHandoffGuruReviews } from "../promo-model/registry-links";
import { capturePromoTitle, NAME_NEEDED } from "../promo-model/capture-title";
import { syncCodesFromPromoCode } from "../promo-model/codes";
import { cleanCreativeCode } from "../../../../../modules/intel/index";

import type { IntelBrand } from "../intel/context";
import { ispyDb } from "./db";
import { getCopy, getPromo, type Viewer } from "./read";

/**
 * Copy an iSpy promo (or copy) into this organization's Promo Analyzer and start the
 * analysis. Idempotent per organization: a second send opens the first promo.
 * The copy used is, in order: a transcript linked from the landing page, the landing
 * page text, else the email text. Its title is the creative code given, else the promo name given (capture-title.ts),
 * never the headline or subject: with neither, nothing is created and the error is NAME_NEEDED (`needsName`).
 */
export async function sendIspyToAnalyzer(input: {
  viewer: Viewer & { orgId: string };
  brand: IntelBrand;
  targetType: "PROMO" | "COPY";
  targetId: string;
  actorId: string;
  creativeCode?: string | null;
  promoName?: string | null;
}): Promise<{ promoId: string; created: boolean; start: () => Promise<void> } | { error: string; needsName?: boolean }> {
  const db = tenantDb(input.viewer.orgId);
  const existing = await db.ispyAnalyzerSend.findFirst({ where: { targetType: input.targetType, targetId: input.targetId } });
  if (existing) {
    const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: existing.promoId, deletedAt: null }, select: { id: true } });
    if (promo) return { promoId: promo.id, created: false, start: async () => undefined };
    await db.ispyAnalyzerSend.deleteMany({ where: { id: existing.id } });
  }
  let headline: string | null;
  let sourceText: string;
  let publisher: string | null = null;
  let gurus: string[] = [];
  // The registry ids the iSpy item already knows (ispy_publishers / ispy_publications).
  let publisherId: string | null = null;
  let publicationId: string | null = null;
  if (input.targetType === "PROMO") {
    const found = await getPromo(input.viewer, input.targetId);
    if (!found) return { error: "That promo is not in your feed." };
    const firstCopy = found.copies[0] ? await getCopy(input.viewer, found.copies[0].id) : null;
    const landing = found.landing;
    const body = landing?.transcriptText?.trim() || landing?.text?.trim() || firstCopy?.text || "";
    if (body.length < 80) return { error: "There is too little text on this promo's page to analyze. Rip the video to get a transcript first." };
    publisher = found.promo.advertiserLabel ?? found.promo.advertiser.label;
    headline = found.promo.headline ?? null;
    const source = landing?.transcriptText ? `transcript (${landing.transcriptUrl})` : landing?.text ? "landing page text" : "email text";
    sourceText = [`iSpy promo from ${publisher}. Landing page: ${found.promo.landingUrl}. First seen ${found.promo.firstSeenOn.toISOString().slice(0, 10)}, ${found.promo.daysDetected} days, ${found.promo.sendCount} sends. Copy below is the ${source}.`, "", body].join("\n");
    gurus = firstCopy?.copy.extraction?.gurus ?? [];
    // The advertiser's publisher is the promo's publisher (the senders may be affiliates).
    publisherId = found.promo.advertiser.publisherId ?? null;
  } else {
    const found = await getCopy(input.viewer, input.targetId);
    if (!found) return { error: "That email is not in your feed." };
    if (found.text.trim().length < 80) return { error: "This email has too little text to analyze." };
    publisher = found.sends[0]?.publisher ?? null;
    headline = found.copy.title;
    sourceText = [`iSpy email copy${publisher ? ` from ${publisher}` : ""}, sent ${found.sends.length} time(s), first ${found.sends[0]!.receivedAt.toISOString().slice(0, 10)}.`, `Subject: ${found.sends[0]!.subject}`, "", found.text].join("\n");
    gurus = found.copy.extraction?.gurus ?? [];
    // The promo's advertiser when the copy has one; else the first send that is not an affiliate's (its own publisher
    // and publication).
    const own = found.sends.find((s) => s.kind !== "AFFILIATE" && s.publisherId);
    publisherId = found.promo?.advertiser.publisherId ?? own?.publisherId ?? null;
    publicationId = own && own.publisherId === publisherId ? own.publicationId : null;
  }
  const title = capturePromoTitle({ creativeCode: cleanCreativeCode(input.creativeCode), promoName: input.promoName, headline, notNames: [publisher ? `${publisher}: ${headline ?? ""}` : null] });
  if (!title) return { error: NAME_NEEDED, needsName: true };
  // Registry links by id, never text (AGENTS.md "One record per real thing"); gurus only by exact name or alias among
  // that publisher's gurus.
  const { data: links, guruReviews } = await handoffPromoLinkData(input.viewer.orgId, { publisherId, publicationId, experts: gurus });
  const promo = await db.promo.create({
    data: {
      organizationId: input.viewer.orgId,
      brandId: input.brand.id,
      title,
      promoCode: cleanCreativeCode(input.creativeCode),
      inputType: "text",
      sourceText: sourceText.slice(0, 400_000),
      ...links,
      source: `ispy-${input.targetType.toLowerCase()}:${input.targetId}`,
      analysisStatus: "QUEUED",
      uploadedById: input.actorId,
    },
    select: { id: true },
  });
  await syncCodesFromPromoCode(input.viewer.orgId, promo.id, cleanCreativeCode(input.creativeCode));
  await openHandoffGuruReviews(input.viewer.orgId, promo.id, guruReviews);
  await db.ispyAnalyzerSend.create({ data: { organizationId: input.viewer.orgId, targetType: input.targetType, targetId: input.targetId, promoId: promo.id, createdById: input.actorId } });
  await appendOrgAudit(input.viewer.orgId, { actorId: input.actorId, action: "ispy.sent_to_analyzer", targetType: input.targetType === "PROMO" ? "ispy_promo" : "ispy_copy", targetId: input.targetId, metadata: { promoId: promo.id } });
  return { promoId: promo.id, created: true, start: () => runPromoAnalysis({ organizationId: input.viewer.orgId, promoId: promo.id, brand: input.brand, actorId: input.actorId }) };
}

/** The org's existing Analyzer promo for an iSpy item, if it was sent before. */
export async function analyzerPromoFor(orgId: string, targetType: "PROMO" | "COPY", targetId: string): Promise<string | null> {
  const row = await tenantDb(orgId).ispyAnalyzerSend.findFirst({ where: { targetType, targetId }, select: { promoId: true } });
  return row?.promoId ?? null;
}

export async function createReport(input: { kind: "NOT_A_PROMO" | "DUPLICATE"; targetType: "EMAIL" | "COPY" | "PROMO"; targetId: string; duplicateOfId: string | null; note: string | null; reporterId: string; reporterOrgId: string | null }): Promise<{ id: string }> {
  return ispyDb((tx) =>
    tx.ispyReport.create({
      data: { kind: input.kind, targetType: input.targetType, targetId: input.targetId, duplicateOfId: input.duplicateOfId, note: input.note?.slice(0, 1000) ?? null, reporterId: input.reporterId, reporterOrgId: input.reporterOrgId },
      select: { id: true },
    }),
  );
}
