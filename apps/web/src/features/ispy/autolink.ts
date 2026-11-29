import { appendPlatformAudit } from "@pubcommand/db";
import { planAutoLinks, type LinkPlan } from "../../../../../modules/ispy/index";
import { ispyDb } from "./db";

/**
 * Link iSpy publishers and publications to the PubCommand organizations, brands and
 * Publication Setup records they are (Monument Traders Alliance → the MTA org; Trade of
 * the Day → its publication). Only fills links that are empty; staff links are kept.
 * A linked publisher becomes INTERNAL so its mail shows as Internal for that org and
 * teaches that brand's Brain. Runs after the iSpy import and from Admin → iSpy → Publications.
 */
export async function autoLinkRegistry(input: { actorId: string | null; dryRun?: boolean }): Promise<LinkPlan> {
  const plan = await ispyDb(async (tx) => {
    const [brands, publishers] = await Promise.all([
      tx.brand.findMany({
        where: { organization: { deletedAt: null } },
        select: { id: true, organizationId: true, name: true, organization: { select: { name: true } } },
      }),
      tx.ispyPublisher.findMany({
        where: { deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] } },
        select: { id: true, name: true, type: true, linkedBrandId: true, publications: { where: { deletedAt: null }, select: { id: true, name: true, linkedCalendarPublicationId: true, lists: { where: { deletedAt: null }, select: { name: true, editorialPubCode: true, dedicatedPubCode: true } } } } },
      }),
    ]);
    // A Publication Setup record already linked to an iSpy publication is not offered again.
    const taken = new Set((await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { not: null } }, select: { linkedCalendarPublicationId: true } })).map((r) => r.linkedCalendarPublicationId!));
    const [allPubs, labels] = await Promise.all([
      tx.calendarPublication.findMany({ where: { brandId: { in: brands.map((b) => b.id) }, deletedAt: null }, select: { id: true, brandId: true, code: true, name: true, dedicatedCode: true } }),
      tx.calendarListMapping.findMany({ where: { brandId: { in: brands.map((b) => b.id) }, pubCode: { not: "" } }, select: { brandId: true, label: true, pubCode: true } }),
    ]);
    const pubs = allPubs.filter((p) => !taken.has(p.id));
    return planAutoLinks(
      brands.map((b) => ({ id: b.id, organizationId: b.organizationId, name: b.name, orgName: b.organization.name, publications: pubs.filter((p) => p.brandId === b.id), listLabels: labels.filter((l) => l.brandId === b.id) })),
      publishers.map((p) => ({ ...p, publications: p.publications.map((pub) => ({ ...pub, lists: pub.lists.map((l) => ({ name: l.name, codes: [l.editorialPubCode, l.dedicatedPubCode].filter((c): c is string => !!c) })) })) })),
    );
  });
  if (input.dryRun) return plan;
  await ispyDb(async (tx) => {
    for (const p of plan.publishers) {
      const row = await tx.ispyPublisher.findUnique({ where: { id: p.publisherId }, select: { type: true } });
      await tx.ispyPublisher.update({ where: { id: p.publisherId }, data: { linkedOrganizationId: p.organizationId, linkedBrandId: p.brandId, ...(row?.type === "COMPETITOR" || row?.type === "UNKNOWN" ? { type: "INTERNAL" } : {}) } });
    }
    for (const p of plan.publications) {
      await tx.ispyPublication.update({ where: { id: p.publicationId }, data: { linkedOrganizationId: p.organizationId, linkedBrandId: p.brandId, linkedCalendarPublicationId: p.calendarPublicationId } });
    }
    // Their mail is now Internal: re-send those copies (and their old sends) to the linked
    // brand's Brain on the next catch-up, and re-decide internal vs external lifts.
    const publisherIds = plan.publishers.map((p) => p.publisherId);
    const publicationIds = plan.publications.map((p) => p.publicationId);
    if (publisherIds.length || publicationIds.length) {
      const copies = await tx.ispyEmail.findMany({ where: { OR: [{ publisherId: { in: publisherIds } }, { publicationId: { in: publicationIds } }], copyId: { not: null } }, select: { copyId: true }, distinct: ["copyId"] });
      await tx.ispyCopy.updateMany({ where: { id: { in: copies.map((c) => c.copyId!) } }, data: { brainSyncedAt: null } });
      await tx.ispyEmail.updateMany({ where: { publisherId: { in: publisherIds }, sendKind: "EXTERNAL" }, data: { sendKind: "INTERNAL" } });
    }
  });
  for (const p of plan.publishers) await appendPlatformAudit({ actorId: input.actorId, action: "ispy.publisher.auto_linked", targetType: "ispy_publisher", targetId: p.publisherId, metadata: { brandId: p.brandId, why: p.why } });
  for (const p of plan.publications) await appendPlatformAudit({ actorId: input.actorId, action: "ispy.publication.auto_linked", targetType: "ispy_publication", targetId: p.publicationId, metadata: { calendarPublicationId: p.calendarPublicationId, why: p.why } });
  return plan;
}
