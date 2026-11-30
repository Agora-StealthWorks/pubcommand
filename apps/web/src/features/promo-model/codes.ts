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
  const promo = await db.promo.findFirst({ where: { id: promoId }, select: { promoCode: true } });
  await db.promo.updateMany({ where: { id: promoId }, data: { promoCode: withCreativeFirst(promo?.promoCode ?? null, clean) } });
}
