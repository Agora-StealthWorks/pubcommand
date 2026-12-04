import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { refreshRecord } from "../ispy/setup-sync";
import { clearRegistryCache, refreshPromoTypes } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { parseTypeInput } from "./core";
import { loadPublicationTypes } from "./store";

/**
 * Publication Setup's **Pub type** field. A publication's type has one owner, its Publications registry record
 * (ispy_publications.funnel, a key from Console → Admin Settings → Publication types). Publication Setup never stores a
 * copy: its Edit page shows the registry type and a save writes it back to the registry record, the same way the
 * record's Name and Code are shared. Only into a registry publication whose publisher belongs to the record's
 * organization (as Name and Code). Promos linked to the publication take the new type (front-end / back-end, graded or
 * not) in the same transaction. The record's old Tier is cleared (it is never used once the type is set here), and the
 * record's Brain note and the brand's websites are refreshed when the type changed.
 */

export type SetupTypeResult = { ok: true; changed: boolean } | { ok: false; error: string };

export async function setSetupRecordType(recordId: string, value: unknown, scope: { organizationId: string; actorId: string | null }): Promise<SetupTypeResult> {
  const text = typeof value === "string" ? value.trim() : "";
  const pub = await ispyDb((tx) =>
    tx.ispyPublication.findFirst({
      where: { linkedCalendarPublicationId: recordId, deletedAt: null },
      select: { id: true, name: true, funnel: true, publisher: { select: { linkedOrganizationId: true } } },
    }),
  );
  // The old Tier: cleared once the type is chosen here, so the nightly sync never brings a cleared type back from it.
  if (pub && pub.publisher.linkedOrganizationId === scope.organizationId) {
    await ispyDb((tx) => tx.calendarPublication.updateMany({ where: { id: recordId, organizationId: scope.organizationId, tier: { not: null } }, data: { tier: null } }));
  }
  if (!pub) return text ? { ok: false, error: "This publication is not in Publications yet, so its Pub type could not be set. PubCommand staff can add it." } : { ok: true, changed: false };
  const parsed = parseTypeInput(await loadPublicationTypes(), text, pub.funnel);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  if (parsed.key === pub.funnel) return { ok: true, changed: false };
  if (pub.publisher.linkedOrganizationId !== scope.organizationId) {
    return { ok: false, error: `${pub.name} in Publications belongs to another organization's publisher, so its Pub type was not changed.` };
  }
  await ispyDb(async (tx) => {
    await tx.ispyPublication.update({ where: { id: pub.id }, data: { funnel: parsed.key } });
    // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
    const promos = await tx.promo.findMany({ where: { publicationRefId: pub.id }, select: { id: true } });
    await refreshPromoTypes(tx, promos.map((p) => p.id), scope.actorId);
  }, { timeout: 120_000 });
  clearRegistryCache();
  scheduleRecordNotes("ispy_publication", pub.id);
  const change = { from: pub.funnel, to: parsed.key };
  await appendPlatformAudit({ actorId: scope.actorId, action: "ispy.publication.updated", targetType: "ispy_publication", targetId: pub.id, metadata: { funnel: change, via: "publication_setup", calendarPublicationId: recordId } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "pubsetup.publication.type_changed", targetType: "calendar_publication", targetId: recordId, metadata: { registryPublicationId: pub.id, ...change } });
  const record = await ispyDb((tx) => tx.calendarPublication.findUnique({ where: { id: recordId }, select: { brandId: true } }));
  if (record) await refreshRecord(scope.organizationId, record.brandId, recordId, scope.actorId);
  return { ok: true, changed: true };
}

/** The Pub type a Publication Setup record shows: its Publications record's type key, and whether the organization may change it. Null: not in Publications. */
export async function setupRecordType(recordId: string, organizationId: string): Promise<{ key: string | null; editable: boolean } | null> {
  const pub = await ispyDb((tx) =>
    tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: recordId, deletedAt: null }, select: { funnel: true, publisher: { select: { linkedOrganizationId: true } } } }),
  );
  return pub ? { key: pub.funnel, editable: pub.publisher.linkedOrganizationId === organizationId } : null;
}
