/**
 * Copy lab page data: the brand's comparisons, one comparison with its status, and the pre-filled variants for
 * "Open in Copy lab" from a promo record.
 */
import { ownerWhere } from "./visibility";
import { NOT_DRAFT_PROMO, tenantDb } from "@pubcommand/db";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { copyLabState, type CopyLabState, type LabSettings, type StoredRun, type StoredVariant } from "./copy-lab-run";
import { bucketOf, monthKey, productOf } from "./pipeline";
import type { PromoBucket } from "./view-types";

/** A comparison left without a result this long, and not running here, is reported as not finished. */
const STALE_MS = 30 * 60 * 1000;

export type ComparisonStatus = { kind: "done" } | { kind: "running"; step: string } | { kind: "failed"; reason: string } | { kind: "stalled" };

export function comparisonStatus(row: { rankingRun1: unknown; createdAt: Date }, state: CopyLabState | null, now = Date.now()): ComparisonStatus {
  const run1 = row.rankingRun1 as StoredRun;
  if (state?.state === "queued" || state?.state === "running") return { kind: "running", step: state.step };
  if (run1.order) return { kind: "done" };
  if (run1.error) return { kind: "failed", reason: run1.error };
  if (state?.state === "failed") return { kind: "failed", reason: state.reason };
  return now - row.createdAt.getTime() < STALE_MS && state?.state !== "done" ? { kind: "running", step: "Starting" } : { kind: "stalled" };
}

export async function listComparisons(organizationId: string, brandId: string) {
  const rows = await tenantDb(organizationId).copyLabComparison.findMany({ where: { brandId }, orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map((row) => {
    const variants = row.variants as unknown as StoredVariant[];
    const run1 = row.rankingRun1 as StoredRun;
    const top = run1.order?.[0] ?? null;
    return {
      id: row.id, title: row.title, product: row.product, createdAt: row.createdAt, tooClose: row.tooClose,
      variants: variants.length, topLabel: top ? `${top} · ${variants.find((v) => v.key === top)?.label ?? ""}` : null,
      winner: row.splitTestWinner, status: comparisonStatus(row, copyLabState(row.id)),
    };
  });
}

/** How often the tool's top pick won, over comparisons with a recorded winner and a clear pick. */
export async function topPickRecord(organizationId: string, brandId: string): Promise<{ recorded: number; won: number }> {
  const rows = await tenantDb(organizationId).copyLabComparison.findMany({ where: { brandId, splitTestWinner: { not: null }, tooClose: false }, select: { rankingRun1: true, splitTestWinner: true } });
  return { recorded: rows.length, won: rows.filter((r) => (r.rankingRun1 as StoredRun).order?.[0] === r.splitTestWinner).length };
}

export async function loadComparison(organizationId: string, brandId: string, id: string) {
  const row = await tenantDb(organizationId).copyLabComparison.findFirst({ where: { id, brandId } });
  if (!row) return null;
  const run1 = row.rankingRun1 as StoredRun & { settings?: LabSettings };
  return {
    row,
    variants: row.variants as unknown as StoredVariant[],
    run1,
    run2: row.rankingRun2 as StoredRun,
    settings: run1.settings ?? null,
    status: comparisonStatus(row, copyLabState(row.id)),
  };
}

export type PrefillVariant = { label: string; promoId: string; versionId: string; words: number };
export type Prefill = { sourcePromoId: string; title: string; product: string; bucket: PromoBucket | null; mailMonth: string | null; variants: PrefillVariant[] };

/**
 * "Open in Copy lab": the promo's current version and the given draft, with the promo's product, bucket and month.
 * `organizationId`/`brandId` are the promo's owner (the console passes any organization's, with `console`: every
 * promo whatever its visibility).
 */
export async function prefillFromPromo(organizationId: string, brandId: string, promoId: string, versionId: string | null, options: { console?: boolean } = {}): Promise<Prefill | null> {
  const db = tenantDb(organizationId);
  const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId, deletedAt: null, ...(options.console ? {} : await ownerWhere(organizationId)) } });
  if (!promo) return null;
  const versions = await db.promoVersion.findMany({ where: { promoId }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, isPrimary: true, wordCount: true, mailMonth: true } });
  const current = versions.find((v) => v.id === promo.currentVersionId) ?? versions.find((v) => v.isPrimary) ?? null;
  const draft = versionId ? versions.find((v) => v.id === versionId) ?? null : null;
  const picked = [current, draft].filter((v, i, all): v is NonNullable<typeof v> => Boolean(v) && all.findIndex((x) => x?.id === v!.id) === i);
  const creative = await db.promoCode.findFirst({ where: { promoId, kind: "creative" }, orderBy: { createdAt: "asc" }, select: { codeKey: true } });
  const codeKey = creative?.codeKey ?? promoCodeKeys(promo.promoCode)[0] ?? null;
  return {
    sourcePromoId: promo.id,
    title: `${promo.title}: ${picked.map((v) => v.label).join(" vs ")}`.slice(0, 160),
    product: productOf(codeKey),
    bucket: bucketOf(promo),
    mailMonth: monthKey(draft?.mailMonth ?? promo.mailMonth),
    variants: picked.map((v) => ({ label: v.id === current?.id ? `Current: ${v.label}` : v.label, promoId: promo.id, versionId: v.id, words: v.wordCount })),
  };
}
