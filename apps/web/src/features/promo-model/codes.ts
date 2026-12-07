/** Promo codes and the Promo Model fields on a promo: shared by the upload and the promo model actions. */
import { tenantDb } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import type { PromoBucket } from "./view-types";

/** "front_end" | "back_end" from a form value (also "fe"/"be" and "front-end"/"back-end"), else null. */
export function parseBucket(value: unknown): PromoBucket | null {
  const v = String(value ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return v === "frontend" || v === "fe" ? "front_end" : v === "backend" || v === "be" ? "back_end" : null;
}

/** A month input ("YYYY-MM") as the first day of that month, or null. */
export function parseMonth(value: unknown): Date | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value ?? "").trim());
  return m ? new Date(`${m[1]}-${m[2]}-01T00:00:00Z`) : null;
}

/** The codes in promos.promo_code, de-duplicated by key, in order: [{ code, codeKey }]. */
export function splitPromoCodes(promoCode: string | null | undefined): { code: string; codeKey: string }[] {
  const out: { code: string; codeKey: string }[] = [];
  const seen = new Set<string>();
  for (const raw of (promoCode ?? "").split(/[,;\n]+/)) {
    const code = raw.trim().slice(0, 80);
    const codeKey = normalizeCode(code);
    if (!codeKey || seen.has(codeKey)) continue;
    seen.add(codeKey);
    out.push({ code, codeKey });
  }
  return out;
}

/** promos.promo_code with the creative code first (other codes kept after it). */
export function withCreativeFirst(promoCode: string | null, code: string): string {
  const key = normalizeCode(code);
  const rest = (promoCode ?? "").split(/[,;\n]+/).map((c) => c.trim()).filter((c) => c && normalizeCode(c) !== key);
  return [code, ...rest].join(", ").slice(0, 300);
}

/**
 * Make `code` the promo's one creative code: promo_codes gets exactly one `creative` row, and promos.promo_code
 * lists it first. An empty code removes the creative row.
 */
export async function setCreativeCode(organizationId: string, promoId: string, code: string | null): Promise<void> {
  const db = tenantDb(organizationId);
  const clean = code?.trim().slice(0, 80) ?? "";
  const key = clean ? normalizeCode(clean) : "";
  await db.promoCode.deleteMany({ where: { promoId, kind: "creative", ...(key ? { NOT: { codeKey: key } } : {}) } });
  if (!key) return;
  const existing = await db.promoCode.findFirst({ where: { promoId, kind: "creative", codeKey: key } });
  if (!existing) await db.promoCode.create({ data: { organizationId, promoId, kind: "creative", code: clean, codeKey: key, source: "manual" } });
  // draft-promos: write path by id: keeps promos.promo_code in step with the creative code just set
  const promo = await db.promo.findFirst({ where: { id: promoId }, select: { promoCode: true } });
  await db.promo.updateMany({ where: { id: promoId }, data: { promoCode: withCreativeFirst(promo?.promoCode ?? null, clean) } });
  await foldPlaceholdersFor(organizationId, promoId, key);
}

/**
 * Register the codes a capture or iSpy hand-off wrote to promos.promo_code as the promo's code records, so Reporting,
 * Promo Model and stats find the promo by them (Reporting's ◆ reads promo_codes, never promos.promo_code). The first
 * code is the one creative code; the others are aliases (source "promo_code"). Aliases this text added before and no
 * longer lists are removed; codes from other sources (performance, copy import, manual aliases) are left alone. Empty
 * text removes the creative row. Idempotent.
 */
export async function syncCodesFromPromoCode(organizationId: string, promoId: string, promoCode: string | null): Promise<void> {
  const db = tenantDb(organizationId);
  const codes = splitPromoCodes(promoCode);
  const [creative, ...aliases] = codes;
  const aliasKeys = aliases.map((c) => c.codeKey);
  await db.promoCode.deleteMany({ where: { promoId, kind: "creative", ...(creative ? { NOT: { codeKey: creative.codeKey } } : {}) } });
  await db.promoCode.deleteMany({ where: { promoId, kind: "alias", source: "promo_code", codeKey: { notIn: aliasKeys } } });
  if (!creative) return;
  const existing = await db.promoCode.findMany({ where: { promoId, kind: { in: ["creative", "alias"] }, codeKey: { in: codes.map((c) => c.codeKey) } }, select: { kind: true, codeKey: true } });
  const has = (kind: string, codeKey: string) => existing.some((row) => row.kind === kind && row.codeKey === codeKey);
  // A save racing this one may have just made the same row: the unique key (promo, kind, code key) keeps one.
  const add = (kind: "creative" | "alias", c: { code: string; codeKey: string }) =>
    has(kind, c.codeKey) ? undefined : db.promoCode.create({ data: { organizationId, promoId, kind, code: c.code, codeKey: c.codeKey, source: "promo_code" } }).catch(ignoreDuplicate);
  await add("creative", creative);
  for (const alias of aliases) await add("alias", alias);
  await foldPlaceholdersFor(organizationId, promoId, creative.codeKey);
}

/**
 * A placeholder made from Reporting with this creative code folds into the promo that now has it
 * (code-placeholders.ts). Not when the promo being saved is itself a placeholder (a person is editing it: the nightly
 * job folds it later). Never throws: the code is saved either way, and the nightly job retries.
 */
async function foldPlaceholdersFor(organizationId: string, promoId: string, codeKey: string): Promise<void> {
  try {
    // draft-promos: by id, only to read its source (a draft is never a results_records placeholder)
    const self = await tenantDb(organizationId).promo.findFirst({ where: { id: promoId }, select: { source: true } });
    if (self?.source === "results_records") return;
    const { foldCodePlaceholders } = await import("./code-placeholders");
    const r = await foldCodePlaceholders({ codeKeys: [codeKey] });
    if (r.errors.length) console.error("[promo-model] folding a placeholder failed", r.errors);
  } catch (error) {
    console.error("[promo-model] folding a placeholder failed", error);
  }
}

function ignoreDuplicate(error: unknown): void {
  if ((error as { code?: string } | null)?.code !== "P2002") throw error;
}
