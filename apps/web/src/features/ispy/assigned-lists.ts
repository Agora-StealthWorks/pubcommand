import { appendPlatformAudit } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { ispyDb } from "./db";
import { ensurePublicationForBrand } from "./structure";

/**
 * A brand's list assignments (Editorial → Stats: send-stat list label → publication code)
 * become lists of that brand's iSpy publication, linked to the Publication Setup record the
 * code belongs to: editorial when it is the record's code, dedicated when it is its dedicated
 * code. People at the organization named these lists, so there is no approval step (Free
 * editorial type; staff can change it). A list with the same name or synonym is linked
 * instead of added. No inbox is made; staff add one when they subscribe.
 */
export async function syncAssignedLists(options: { brandId?: string } = {}): Promise<{ added: number; linked: number }> {
  const mappings = await ispyDb((tx) => tx.calendarListMapping.findMany({ where: { pubCode: { not: "" }, ...(options.brandId ? { brandId: options.brandId } : {}) }, select: { brandId: true, label: true, pubCode: true }, take: 5000 }));
  if (!mappings.length) return { added: 0, linked: 0 };
  const added: string[] = [];
  let linked = 0;
  for (const brandId of [...new Set(mappings.map((m) => m.brandId))]) {
    await ispyDb(async (tx) => {
      const records = await tx.calendarPublication.findMany({ where: { brandId, deletedAt: null }, select: { id: true, code: true, dedicatedCode: true } });
      const mine = mappings.filter((m) => m.brandId === brandId);
      const recordFor = (code: string) => {
        const c = code.toUpperCase();
        const editorial = records.find((r) => r.code.toUpperCase() === c);
        if (editorial) return { record: editorial, kind: "EDITORIAL" as const };
        const dedicated = records.find((r) => (r.dedicatedCode ?? "").toUpperCase() === c);
        return dedicated ? { record: dedicated, kind: "DEDICATED" as const } : null;
      };
      if (!mine.some((m) => recordFor(m.pubCode))) return;
      const publicationId = await ensurePublicationForBrand(tx, brandId);
      if (!publicationId) return;
      const pub = (await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true } }))!;
      const lists = await tx.ispyList.findMany({ where: { deletedAt: null, publisherId: pub.publisherId }, select: { id: true, name: true, synonyms: true, publicationId: true, linkedCalendarPublicationId: true } });
      for (const m of mine) {
        const hit = recordFor(m.pubCode);
        const key = canonListName(m.label);
        if (!hit || !key) continue;
        const existing = lists.find((l) => canonListName(l.name) === key || l.synonyms.some((s) => canonListName(s) === key));
        if (existing) {
          if (!existing.linkedCalendarPublicationId) {
            await tx.ispyList.update({ where: { id: existing.id }, data: { linkedCalendarPublicationId: hit.record.id, kind: hit.kind } });
            existing.linkedCalendarPublicationId = hit.record.id;
            linked += 1;
          }
          continue;
        }
        const row = await tx.ispyList.create({
          data: {
            publisherId: pub.publisherId,
            publicationId,
            name: m.label.trim().slice(0, 200),
            category: "FREE_EDITORIAL",
            kind: hit.kind,
            linkedCalendarPublicationId: hit.record.id,
            ...(hit.kind === "DEDICATED" ? { dedicatedPubCode: hit.record.dedicatedCode } : { editorialPubCode: hit.record.code }),
          },
          select: { id: true, name: true, synonyms: true, publicationId: true, linkedCalendarPublicationId: true },
        });
        lists.push(row);
        added.push(row.id);
      }
    }, { timeout: 120_000 });
  }
  for (const id of added) await appendPlatformAudit({ actorId: null, action: "ispy.list.created", targetType: "ispy_list", targetId: id, metadata: { why: "list assignment" } });
  return { added: added.length, linked };
}
