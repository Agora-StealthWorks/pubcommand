import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { syncRegistryBrandsToOrganizations } from "./org-brand";
import { ispyDb } from "../ispy/db";
import { ensureSetupRecord, pushSetupToRegistry } from "../ispy/setup-sync";
import { addSetupEditors, emptyOrganizationEditors, ensureSetupEditorsForOrganization, type OrganizationEditorsResult } from "../ispy/setup-editors";
import { ensureIspyBrand, ensurePublicationForRecord, orgUnlinkedKey } from "../ispy/structure";
import { clearRegistryCache } from "../promo-model/registry-links";

/**
 * "Link to publisher" (console → Organizations → an organization): a PubCommand organization is one registry publisher
 * (ispy_publishers.linked_organization_id). One publisher per organization and one organization per publisher.
 *
 * Linking brings the organization's records into the registry right away, under that publisher, whatever its niche
 * and whether or not it has the iSpy app: every brand becomes a registry brand, and every Publication Setup record
 * (except deleted ones and ones staff removed from the registry) becomes a registry publication linked to it — the
 * same matching the rest of the registry uses (features/ispy/structure.ts: an existing publication linked to the
 * record, or one with its code or name, is reused, never duplicated). Publications already in the registry under
 * another publisher move here, and their promos' publisher moves with them. Then every editor guru of the publisher
 * becomes a Publication Setup editor of the organization, linked to the records of the publications it edits
 * (setup-editors.ts; contributor-only gurus are only counted). Idempotent. Audited on the platform and
 * on the organization (targetType "organization").
 */

export type LinkResult =
  | {
      ok: true;
      publisherId: string;
      publisherName: string;
      createdPublisher: boolean;
      unlinked: string[];
      brands: number;
      publications: { created: number; linked: number; moved: number };
      promosMoved: number;
      /** The publisher's registry publications given a Publication Setup record now, and the ones that could not be (why). */
      setupRecords: { created: number; linked: number; skipped: { id: string; name: string; reason: string }[] };
      /**
       * The publisher's editor gurus brought into Publication Setup as editors (created, matched, linked to records),
       * how many editor gurus there are, how many edit no recorded publication yet, and the contributor-only gurus
       * skipped.
       */
      editors: OrganizationEditorsResult;
    }
  | { ok: false; error: string };

const feedForNiche = (niche: string | null | undefined) => ((niche ?? "").toLowerCase() === "health" ? "HEALTH" : "FINPUB");

/** `publisherId: "new"` creates a publisher with the organization's name. */
export async function linkOrganizationToPublisher(input: { organizationId: string; publisherId: string | "new"; actorId: string | null; keepType?: boolean }): Promise<LinkResult> {
  const step = await ispyDb(async (tx) => {
    const org = await tx.organization.findFirst({ where: { id: input.organizationId, deletedAt: null }, select: { id: true, name: true, brands: { select: { id: true, niche: true } } } });
    if (!org) return { error: "That organization no longer exists." } as const;
    let publisherId: string;
    let createdPublisher = false;
    if (input.publisherId === "new") {
      const made = await tx.ispyPublisher.create({
        data: { name: org.name, type: "INTERNAL", feed: feedForNiche(org.brands.find((b) => b.niche)?.niche), linkedOrganizationId: org.id, isConfirmed: true },
        select: { id: true },
      });
      publisherId = made.id;
      createdPublisher = true;
    } else {
      const p = await tx.ispyPublisher.findFirst({ where: { id: input.publisherId, deletedAt: null }, select: { id: true, name: true, type: true, linkedOrganizationId: true } });
      if (!p) return { error: "That publisher no longer exists." } as const;
      if (p.type === "AFFILIATE" || p.type === "GROUP") return { error: `${p.name} is ${p.type === "GROUP" ? "a group" : "an affiliate"}: link the organization to a publisher.` } as const;
      if (p.linkedOrganizationId && p.linkedOrganizationId !== org.id) {
        const other = await tx.organization.findUnique({ where: { id: p.linkedOrganizationId }, select: { name: true, deletedAt: true } });
        if (other && !other.deletedAt) return { error: `${p.name} is already linked to ${other.name}. Unlink it there first.` } as const;
      }
      publisherId = p.id;
      // A publisher form keeps the type staff picked there (keepType); Link to publisher makes a competitor ours.
      await tx.ispyPublisher.update({ where: { id: p.id }, data: { linkedOrganizationId: org.id, ...(!input.keepType && (p.type === "COMPETITOR" || p.type === "UNKNOWN") ? { type: "INTERNAL" } : {}) } });
    }
    // Linked again: automatic linking (structure.ts ensurePublisherForOrg) may work for it again.
    await tx.ispySetting.deleteMany({ where: { key: orgUnlinkedKey(org.id) } });
    // One publisher per organization: any other publisher linked to it lets go.
    const previous = await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: org.id, NOT: { id: publisherId } }, select: { id: true } });
    if (previous.length) await tx.ispyPublisher.updateMany({ where: { id: { in: previous.map((p) => p.id) } }, data: { linkedOrganizationId: null } });
    // Every brand of the organization is a brand of the publisher.
    for (const b of org.brands) await ensureIspyBrand(tx, publisherId, b.id);
    const publisherName = (await tx.ispyPublisher.findUniqueOrThrow({ where: { id: publisherId }, select: { name: true } })).name;
    return { publisherId, publisherName, createdPublisher, unlinked: previous.map((p) => p.id), brands: org.brands.length };
  }, { timeout: 120_000 });
  if ("error" in step) return { ok: false, error: step.error ?? "Could not link." };

  // Every Publication Setup record: one transaction each (a large organization must not hold one long lock).
  const records = await ispyDb((tx) =>
    tx.calendarPublication.findMany({ where: { organizationId: input.organizationId, deletedAt: null }, orderBy: { name: "asc" }, take: 2000, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true } }),
  );
  // A record staff removed from the registry (a removed publication still holds it) stays out, as everywhere else.
  const removed = new Set(
    (await ispyDb((tx) => tx.ispyPublication.findMany({ where: { deletedAt: { not: null }, linkedCalendarPublicationId: { in: records.map((r) => r.id) } }, select: { linkedCalendarPublicationId: true } }))).map((r) => r.linkedCalendarPublicationId!),
  );
  const live = new Set((await ispyDb((tx) => tx.ispyPublication.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { in: records.map((r) => r.id) } }, select: { linkedCalendarPublicationId: true } }))).map((r) => r.linkedCalendarPublicationId!));
  const publications = { created: 0, linked: 0, moved: 0 };
  for (const record of records) {
    if (removed.has(record.id) && !live.has(record.id)) continue;
    const done = await ispyDb(async (tx) => {
      const before = await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: record.id, deletedAt: null }, select: { id: true, publisherId: true } });
      const made = await ensurePublicationForRecord(tx, record);
      return made ? { ...made, movedFrom: before && before.publisherId !== step.publisherId ? before.publisherId : null } : null;
    }, { timeout: 60_000 }).catch((error: unknown) => {
      console.error("[publications] link: record failed", record.id, error);
      return null;
    });
    if (!done) continue;
    // A registry publication with no pub code takes the record's (never overwrites a value it has).
    await pushSetupToRegistry(record.id, input.actorId, "fill").catch(() => null);
    if (done.created) publications.created += 1;
    else publications.linked += 1;
    if (done.movedFrom) {
      publications.moved += 1;
    }
  }

  // Promos of this publisher's publications carry this publisher (a publication has one publisher). Checked on every
  // run, not only for publications that moved now, so a run cut short is repaired by the next one. Audited on each
  // promo's organization.
  const moved = await ispyDb(async (tx) => {
    // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
    const rows = await tx.promo.findMany({
      where: { publicationRef: { publisherId: step.publisherId, deletedAt: null }, OR: [{ publisherRefId: null }, { NOT: { publisherRefId: step.publisherId } }] },
      select: { id: true, organizationId: true, publicationRefId: true },
    });
    if (rows.length) await tx.promo.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { publisherRefId: step.publisherId } });
    return rows;
  }, { timeout: 120_000 });
  clearRegistryCache();
  // The publisher's registry brands that the organization does not have yet become its brands (audited there).
  await syncRegistryBrandsToOrganizations(input.actorId, { publisherId: step.publisherId }).catch((error: unknown) => console.error("[publications] link: brands failed", error));
  // The other direction: every live registry publication of the publisher with no Publication Setup record gets one
  // (whatever its age: linking is the deliberate step that brings them into the organization's wiki). A publication
  // needs a pub code and a brand (its own, or the organization's only one); the rest are reported with the reason.
  const setupRecords = { created: 0, linked: 0, skipped: [] as { id: string; name: string; reason: string }[] };
  const editors: OrganizationEditorsResult = emptyOrganizationEditors();
  const unrecorded = await ispyDb((tx) =>
    tx.ispyPublication.findMany({ where: { publisherId: step.publisherId, deletedAt: null, linkedCalendarPublicationId: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 1000 }),
  );
  for (const p of unrecorded) {
    const made = await ensureSetupRecord(p.id, input.actorId, "organization_link").catch((error: unknown) => {
      console.error("[publications] link: setup record failed", p.id, error);
      return null;
    });
    if (made?.action === "created" || made?.action === "linked") addSetupEditors(editors, made.editors);
    if (made?.action === "created") setupRecords.created++;
    else if (made?.action === "linked") setupRecords.linked++;
    else if (made?.action === "skipped") setupRecords.skipped.push({ id: p.id, name: p.name, reason: made.warning.message });
    else if (!made) setupRecords.skipped.push({ id: p.id, name: p.name, reason: "could not be created (an error was logged)" });
  }

  // Every editor guru of the publisher becomes a Publication Setup editor of the organization: in the brand of the
  // recorded publications it edits (linked to them), else its publication's brand, the brand named like the publisher,
  // or the first brand. Contributor-only gurus are counted, never made (setup-editors.ts).
  const org = await ensureSetupEditorsForOrganization(input.organizationId, input.actorId, "organization_link");
  addSetupEditors(editors, org);
  Object.assign(editors, { editorGurus: org.editorGurus, withoutRecord: org.withoutRecord, contributors: org.contributors });

  const metadata = {
    publisherId: step.publisherId,
    createdPublisher: step.createdPublisher,
    unlinkedPublisherIds: step.unlinked,
    brands: step.brands,
    publicationsCreated: publications.created,
    publicationsLinked: publications.linked,
    publicationsMoved: publications.moved,
    promosMoved: moved.length,
    setupRecordsCreated: setupRecords.created,
    setupRecordsLinked: setupRecords.linked,
    setupRecordsSkipped: setupRecords.skipped.length,
    setupEditorsCreated: editors.created,
    setupEditorsMatched: editors.matched,
    setupEditorLinks: editors.linked,
    setupEditorGurus: editors.editorGurus,
    setupEditorGurusWithoutRecord: editors.withoutRecord,
    setupContributorGurusSkipped: editors.contributors,
  };
  if (step.createdPublisher) {
    await appendPlatformAudit({ actorId: input.actorId, action: "ispy.publisher.created", targetType: "ispy_publisher", targetId: step.publisherId, metadata: { via: "organization_link", organizationId: input.organizationId } });
  }
  for (const id of step.unlinked) {
    await appendPlatformAudit({ actorId: input.actorId, action: "ispy.publisher.unlinked", targetType: "ispy_publisher", targetId: id, metadata: { organizationId: input.organizationId, replacedBy: step.publisherId } });
  }
  await appendPlatformAudit({ actorId: input.actorId, action: "organization.publisher_linked", targetType: "organization", targetId: input.organizationId, metadata });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "organization.publisher_linked", targetType: "organization", targetId: input.organizationId, metadata });
  for (const p of moved) {
    await appendOrgAudit(p.organizationId, { actorId: input.actorId, action: "promo.registry_linked", targetType: "promo", targetId: p.id, metadata: { publisherId: step.publisherId, publicationId: p.publicationRefId, reason: "publication_moved" } }).catch(() => undefined);
  }
  return { ok: true, publisherId: step.publisherId, publisherName: step.publisherName, createdPublisher: step.createdPublisher, unlinked: step.unlinked, brands: step.brands, publications, promosMoved: moved.length, setupRecords, editors };
}

/**
 * Unlink: the organization is no longer any publisher. Registry records stay where they are (nothing is deleted).
 * It is remembered (ispy_settings `org-unlinked:<orgId>`): until staff link it again, syncs and Publication Setup
 * saves neither re-link it by name nor make a new publisher for it. Audited like a link.
 */
export async function unlinkOrganizationPublisher(input: { organizationId: string; actorId: string | null }): Promise<{ unlinked: string[] }> {
  const unlinked = await ispyDb(async (tx) => {
    const rows = await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: input.organizationId }, select: { id: true } });
    if (rows.length) await tx.ispyPublisher.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { linkedOrganizationId: null } });
    // Remember it, so syncs and Publication Setup saves do not link it again by name or make a new publisher.
    const value = { unlinkedAt: new Date().toISOString(), actorId: input.actorId };
    await tx.ispySetting.upsert({ where: { key: orgUnlinkedKey(input.organizationId) }, create: { key: orgUnlinkedKey(input.organizationId), value }, update: { value } });
    return rows.map((r) => r.id);
  });
  if (!unlinked.length) return { unlinked };
  clearRegistryCache();
  for (const id of unlinked) {
    await appendPlatformAudit({ actorId: input.actorId, action: "ispy.publisher.unlinked", targetType: "ispy_publisher", targetId: id, metadata: { organizationId: input.organizationId } });
  }
  const metadata = { unlinkedPublisherIds: unlinked };
  await appendPlatformAudit({ actorId: input.actorId, action: "organization.publisher_unlinked", targetType: "organization", targetId: input.organizationId, metadata });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "organization.publisher_unlinked", targetType: "organization", targetId: input.organizationId, metadata });
  return { unlinked };
}

export type OrganizationPublisherLink = {
  publisher: { id: string; name: string; type: string; feed: string } | null;
  /** Registry publishers that can be picked (live, not groups or affiliates), with the organization each is linked to. */
  options: { id: string; name: string; feed: string; type: string; linkedTo: string | null }[];
  counts: { brands: number; registryBrands: number; setupRecords: number; setupInRegistry: number; publications: number };
};

/** What the organization page shows: its publisher, the pickable publishers, and how much of it is in the registry. */
export async function loadOrganizationPublisherLink(organizationId: string): Promise<OrganizationPublisherLink> {
  return ispyDb(async (tx) => {
    const [linked, options, orgs, brands, records] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { linkedOrganizationId: organizationId, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, type: true, feed: true } }),
      tx.ispyPublisher.findMany({ where: { deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, feed: true, type: true, linkedOrganizationId: true } }),
      tx.organization.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
      tx.brand.findMany({ where: { organizationId }, select: { id: true } }),
      tx.calendarPublication.findMany({ where: { organizationId, deletedAt: null }, select: { id: true } }),
    ]);
    const publisher = linked[0] ?? null;
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const [registryBrands, setupInRegistry, publications] = publisher
      ? await Promise.all([
          tx.ispyBrand.count({ where: { publisherId: publisher.id, deletedAt: null, linkedBrandId: { in: brands.map((b) => b.id) } } }),
          tx.ispyPublication.count({ where: { deletedAt: null, linkedCalendarPublicationId: { in: records.map((r) => r.id) } } }),
          tx.ispyPublication.count({ where: { deletedAt: null, publisherId: publisher.id } }),
        ])
      : [0, 0, 0];
    return {
      publisher,
      options: options.map((o) => ({ id: o.id, name: o.name, feed: o.feed, type: o.type, linkedTo: o.linkedOrganizationId ? (orgName.get(o.linkedOrganizationId) ?? null) : null })),
      counts: { brands: brands.length, registryBrands, setupRecords: records.length, setupInRegistry, publications },
    };
  });
}
