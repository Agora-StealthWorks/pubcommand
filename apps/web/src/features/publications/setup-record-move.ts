import { appendOrgAudit } from "@pubcommand/db";
import type { IspyTx } from "../ispy/db";

/**
 * Moving a Publication Setup record (calendar_publications) to another PubCommand brand of the same organization, with
 * everything that hangs off it by brand: its issues and send-stat list mappings (by brand + pub code), its calendar
 * promos, testimonials, testimonial capture links and Track Record service (by record id). The record keeps its id,
 * code and editors; its slug gets a "-2"… suffix when the brand already uses it, and its category becomes the target
 * brand's category of the same name (else none). A pub code the target brand already has (even archived) is refused.
 * Used by "Move publications to another brand" (move-brand.ts) so a publication whose record decides its brand moves
 * with its record. Audited on the organization: `pubsetup.publication.brand_moved`.
 */
export async function moveSetupRecordToBrand(tx: IspyTx, recordId: string, toBrandId: string, actorId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const rec = await tx.calendarPublication.findUnique({ where: { id: recordId }, select: { id: true, brandId: true, organizationId: true, code: true, slug: true, categoryId: true, name: true } });
  if (!rec) return { ok: false, error: "its Publication Setup record no longer exists" };
  if (rec.brandId === toBrandId) return { ok: true };
  const to = await tx.brand.findUnique({ where: { id: toBrandId }, select: { id: true, name: true, organizationId: true } });
  if (!to) return { ok: false, error: "the new brand's PubCommand brand no longer exists" };
  if (to.organizationId !== rec.organizationId) return { ok: false, error: `its Publication Setup record is in another organization than ${to.name}` };
  const clash = await tx.calendarPublication.findFirst({ where: { brandId: toBrandId, code: rec.code }, select: { name: true } });
  if (clash) return { ok: false, error: `${to.name} already has the pub code ${rec.code} (${clash.name}) in Publication Setup` };
  let slug = rec.slug;
  for (let n = 2; await tx.calendarPublication.findFirst({ where: { brandId: toBrandId, slug }, select: { id: true } }); n += 1) slug = `${rec.slug}-${n}`;
  let categoryId: string | null = null;
  if (rec.categoryId) {
    const cat = await tx.pubCategory.findUnique({ where: { id: rec.categoryId }, select: { name: true } });
    if (cat) categoryId = (await tx.pubCategory.findFirst({ where: { brandId: toBrandId, name: { equals: cat.name, mode: "insensitive" } }, select: { id: true } }))?.id ?? null;
  }
  const from = rec.brandId;
  await tx.calendarPublication.update({ where: { id: rec.id }, data: { brandId: toBrandId, slug, categoryId } });
  const issues = await tx.calendarIssue.updateMany({ where: { brandId: from, publicationCode: rec.code }, data: { brandId: toBrandId } });
  // Send-stat label mappings: unique per brand + label, so a label the target already maps stays where it is.
  const taken = new Set((await tx.calendarListMapping.findMany({ where: { brandId: toBrandId }, select: { labelKey: true } })).map((m) => m.labelKey));
  const mappings = await tx.calendarListMapping.findMany({ where: { brandId: from, pubCode: rec.code }, select: { id: true, labelKey: true } });
  const movable = mappings.filter((m) => !taken.has(m.labelKey)).map((m) => m.id);
  if (movable.length) await tx.calendarListMapping.updateMany({ where: { id: { in: movable } }, data: { brandId: toBrandId } });
  await tx.calendarPromo.updateMany({ where: { calendarPublicationId: rec.id }, data: { brandId: toBrandId } });
  await tx.testimonial.updateMany({ where: { publicationId: rec.id }, data: { brandId: toBrandId } });
  await tx.testimonialCaptureLink.updateMany({ where: { publicationId: rec.id }, data: { brandId: toBrandId } });
  await tx.trackRecordService.updateMany({ where: { publicationId: rec.id }, data: { brandId: toBrandId } });
  await appendOrgAudit(rec.organizationId, {
    actorId,
    action: "pubsetup.publication.brand_moved",
    targetType: "calendar_publication",
    targetId: rec.id,
    metadata: { fromBrandId: from, toBrandId, issues: issues.count, mappings: movable.length },
  });
  return { ok: true };
}
