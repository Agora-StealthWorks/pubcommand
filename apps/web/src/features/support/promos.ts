import { NOT_DRAFT_PROMO, tenantDb } from "@pubcommand/db";
import { contentHash } from "../../../../../modules/support/render";
import { saveRecord, type SaveResult } from "./records";

/**
 * Promos as a Support Knowledge source: the promo's copy as written (its current version, else the
 * text it was analyzed from), so an agent can quote what an editor said. Never the analysis, scores
 * or results. Each promo becomes a DRAFT record (category promos, source promo, sourceRef promo:<id>);
 * a publisher reviews it before agents see it. Re-adding refreshes the text unless it was edited here.
 */

export type PromoChoice = { id: string; title: string; createdAt: Date; chars: number; recordId: string | null; recordStatus: string | null };

const PROMO_BODY_MAX = 50_000;
/** Only the brand's own live promos: never market/competitor or affiliate captures, never one merged into another. */
const OWN_PROMO = { ownership: "internal", mergedIntoId: null } as const;

export async function promoChoices(organizationId: string, brandId: string, q = ""): Promise<PromoChoice[]> {
  const db = tenantDb(organizationId);
  const promos = await db.promo.findMany({
    where: { ...NOT_DRAFT_PROMO, ...OWN_PROMO, brandId, deletedAt: null, ...(q.trim() ? { title: { contains: q.trim().slice(0, 100), mode: "insensitive" as const } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: { id: true, title: true, createdAt: true, sourceText: true, currentVersion: { select: { text: true } } },
  });
  const records = await db.supportRecord.findMany({ where: { brandId, sourceRef: { in: promos.map((p) => `promo:${p.id}`) } }, select: { id: true, status: true, sourceRef: true } });
  const byRef = new Map(records.map((r) => [r.sourceRef, r]));
  return promos.map((p) => {
    const record = byRef.get(`promo:${p.id}`);
    return { id: p.id, title: p.title, createdAt: p.createdAt, chars: (p.currentVersion?.text || p.sourceText).length, recordId: record?.id ?? null, recordStatus: record?.status ?? null };
  });
}

export async function addPromoRecord(scope: { organizationId: string; brandId: string; actorId: string }, promoId: string): Promise<SaveResult & { changed?: boolean }> {
  const db = tenantDb(scope.organizationId);
  const promo = await db.promo.findFirst({
    where: { ...NOT_DRAFT_PROMO, ...OWN_PROMO, id: promoId, brandId: scope.brandId, deletedAt: null },
    select: { id: true, title: true, sourceText: true, currentVersion: { select: { text: true } } },
  });
  if (!promo) return { ok: false, error: "That promo no longer exists." };
  const text = (promo.currentVersion?.text || promo.sourceText).trim();
  if (!text) return { ok: false, error: "That promo has no copy to add." };
  const sourceRef = `promo:${promo.id}`;
  const existing = await db.supportRecord.findFirst({ where: { brandId: scope.brandId, sourceRef }, select: { id: true, locked: true, audience: true, status: true, sourceHash: true } });
  if (existing?.locked) return { ok: false, error: "That promo's record was edited here, so it is not refreshed. Unlock it on its record page first." };
  if (existing && existing.sourceHash === contentHash(text)) return { ok: true, id: existing.id, gateHits: [], status: existing.status, changed: false };
  const body = `What ${promo.title} says, as written. Quote it; do not add to it.\n\n${text.slice(0, PROMO_BODY_MAX)}`;
  const saved = await saveRecord(
    { organizationId: scope.organizationId, brandId: scope.brandId, actorId: scope.actorId, canPublish: false },
    existing?.id ?? null,
    { category: "promos", audience: existing?.audience ?? "public", status: "draft", title: promo.title.slice(0, 300), body, tags: "promo" },
    { source: "promo", sourceRef, sourceHash: contentHash(text), note: "Promo copy refreshed" },
  );
  return saved.ok ? { ...saved, changed: true } : saved;
}
