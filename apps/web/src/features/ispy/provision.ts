import { appendOrgAudit, organizationHasModule } from "@pubcommand/db";
import { ispyDb } from "./db";
import { provisionFromPublicationSetup } from "./admin";
import { syncAssignedLists } from "./assigned-lists";

/** Publishing brands iSpy tracks even when their organization does not use the iSpy app. */
const PUBLISHING_NICHES = new Set(["finance", "health"]);

/** True when a live registry publisher is linked to the organization (Console → Organizations → Publisher). */
export async function orgHasLinkedPublisher(organizationId: string): Promise<boolean> {
  const row = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { linkedOrganizationId: organizationId, deletedAt: null }, select: { id: true } }));
  return Boolean(row);
}

/**
 * Called after Publication Setup creates a publication (form or import), and by the inbox
 * poll for any recent one that was missed. It applies to organizations with iSpy, to every
 * finance or health brand, and to every organization linked to a registry publisher (Link to
 * publisher works whatever the niche). Never throws.
 */
export async function provisionIspyPublication(input: { organizationId: string; brandId: string; calendarPublicationId: string; name: string; actorId: string | null }): Promise<void> {
  try {
    const brand = await ispyDb((tx) => tx.brand.findUnique({ where: { id: input.brandId }, select: { niche: true } }));
    const niche = (brand?.niche ?? "").toLowerCase();
    if (!PUBLISHING_NICHES.has(niche) && !(await organizationHasModule(input.organizationId, "intel")) && !(await orgHasLinkedPublisher(input.organizationId))) return;
    const made = await provisionFromPublicationSetup({ ...input, niche: brand?.niche ?? null });
    // Its list assignments (Editorial → Stats) become its iSpy lists.
    await syncAssignedLists({ brandId: input.brandId }).catch((error: unknown) => console.error("[ispy] assigned lists failed", error));
    if (made) {
      await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "ispy.publication.provisioned", targetType: "ispy_publication", targetId: made.publicationId, metadata: { inboxCreated: Boolean(made.inbox), reusedExisting: made.reused } });
    }
  } catch (error) {
    console.error("[ispy] provisioning failed", input.calendarPublicationId, error);
  }
}

/**
 * Safety net: Publication Setup records made in the last 14 days that iSpy has not taken in
 * (a save whose follow-up was cut short, or rows made another way) are provisioned now.
 * Only recent ones, so a publication staff removed from iSpy on purpose is not brought back.
 */
export async function provisionMissedPublications(days = 14): Promise<number> {
  const since = new Date(Date.now() - days * 86_400_000);
  const missed = await ispyDb(async (tx) => {
    // Held by a publication (even a removed one, so it is not brought back): taken.
    const linked = new Set((await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { not: null } }, select: { linkedCalendarPublicationId: true } })).map((r) => r.linkedCalendarPublicationId!));
    const recent = await tx.calendarPublication.findMany({ where: { createdAt: { gte: since }, deletedAt: null, status: { not: "retired" } }, select: { id: true, name: true, organizationId: true, brandId: true }, take: 500 });
    // Deleted organizations and brands are left alone.
    const liveOrgs = new Set((await tx.organization.findMany({ where: { id: { in: [...new Set(recent.map((r) => r.organizationId))] }, deletedAt: null }, select: { id: true } })).map((o) => o.id));
    const liveBrands = new Set((await tx.brand.findMany({ where: { id: { in: [...new Set(recent.map((r) => r.brandId))] } }, select: { id: true } })).map((b) => b.id));
    return recent.filter((r) => !linked.has(r.id) && liveOrgs.has(r.organizationId) && liveBrands.has(r.brandId));
  });
  for (const r of missed) await provisionIspyPublication({ organizationId: r.organizationId, brandId: r.brandId, calendarPublicationId: r.id, name: r.name, actorId: null });
  return missed.length;
}
