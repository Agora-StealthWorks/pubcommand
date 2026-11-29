import { appendPlatformAudit } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { ispyDb } from "./db";

/**
 * A brand's list assignments (Editorial → Stats: send-stat list label → publication code)
 * become iSpy lists under the iSpy publication linked to that Publication Setup record. These
 * are lists people at the organization named themselves, so no approval step: the list is
 * added (Free editorial; staff can change the type), linked to the record, with the code it
 * was assigned as its editorial or dedicated pub code. An existing list with the same name or
 * synonym is linked instead of added. No inbox is made; staff add one when they subscribe.
 */
export async function syncAssignedLists(options: { brandId?: string } = {}): Promise<{ added: number; linked: number }> {
  const result = await ispyDb(async (tx) => {
    const pubs = await tx.ispyPublication.findMany({
      where: { deletedAt: null, linkedCalendarPublicationId: { not: null }, ...(options.brandId ? { linkedBrandId: options.brandId } : {}) },
      select: { id: true, publisherId: true, linkedCalendarPublicationId: true, lists: { where: { deletedAt: null }, select: { id: true, name: true, synonyms: true, linkedCalendarPublicationId: true } } },
    });
    if (!pubs.length) return { added: [] as string[], linked: 0 };
    const records = await tx.calendarPublication.findMany({ where: { id: { in: pubs.map((p) => p.linkedCalendarPublicationId!) }, deletedAt: null }, select: { id: true, brandId: true, code: true, dedicatedCode: true } });
    const recordById = new Map(records.map((r) => [r.id, r]));
    const mappings = await tx.calendarListMapping.findMany({ where: { brandId: { in: [...new Set(records.map((r) => r.brandId))] }, pubCode: { not: "" } }, select: { brandId: true, label: true, pubCode: true } });
    const added: string[] = [];
    let linked = 0;
    for (const pub of pubs) {
      const record = recordById.get(pub.linkedCalendarPublicationId!);
      if (!record) continue;
      const code = record.code.toUpperCase();
      const ded = (record.dedicatedCode ?? "").toUpperCase();
      const assigned = mappings.filter((m) => m.brandId === record.brandId && [code, ded].filter(Boolean).includes(m.pubCode.toUpperCase()));
      for (const m of assigned) {
        const key = canonListName(m.label);
        if (!key) continue;
        const existing = pub.lists.find((l) => canonListName(l.name) === key || l.synonyms.some((s) => canonListName(s) === key));
        if (existing) {
          if (!existing.linkedCalendarPublicationId) {
            await tx.ispyList.update({ where: { id: existing.id }, data: { linkedCalendarPublicationId: record.id } });
            existing.linkedCalendarPublicationId = record.id;
            linked += 1;
          }
          continue;
        }
        const isDed = !!ded && m.pubCode.toUpperCase() === ded;
        const row = await tx.ispyList.create({
          data: {
            publisherId: pub.publisherId,
            publicationId: pub.id,
            name: m.label.trim().slice(0, 200),
            category: "FREE_EDITORIAL",
            linkedCalendarPublicationId: record.id,
            ...(isDed ? { dedicatedPubCode: record.dedicatedCode } : { editorialPubCode: record.code }),
          },
          select: { id: true, name: true, synonyms: true, linkedCalendarPublicationId: true },
        });
        pub.lists.push(row);
        added.push(row.id);
      }
    }
    return { added, linked };
  }, { timeout: 120_000 });
  for (const id of result.added) await appendPlatformAudit({ actorId: null, action: "ispy.list.created", targetType: "ispy_list", targetId: id, metadata: { why: "list assignment" } });
  return { added: result.added.length, linked: result.linked };
}
