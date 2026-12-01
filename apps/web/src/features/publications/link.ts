import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { pushSetupToRegistry } from "../ispy/setup-sync";
import { ensureIspyBrand, ensurePublicationForRecord } from "../ispy/structure";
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
 * another publisher move here, and their promos' publisher moves with them. Idempotent. Audited on the platform and
 * on the organization (targetType "organization").
 */

export type LinkResult =
  | { ok: true; publisherId: string; publisherName: string; createdPublisher: boolean; unlinked: string[]; brands: number; publications: { created: number; linked: number; moved: number }; promosMoved: number }
  | { ok: false; error: string };

const feedForNiche = (niche: string | null | undefined) => ((niche ?? "").toLowerCase() === "health" ? "HEALTH" : "FINPUB");

/** `publisherId: "new"` creates a publisher with the organization's name. */
export async function linkOrganizationToPublisher(input: { organizationId: string; publisherId: string | "new"; actorId: string | null }): Promise<LinkResult> {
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
      await tx.ispyPublisher.update({ where: { id: p.id }, data: { linkedOrganizationId: org.id, ...(p.type === "COMPETITOR" || p.type === "UNKNOWN" ? { type: "INTERNAL" } : {}) } });
    }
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
  const movedPublicationIds: string[] = [];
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
      movedPublicationIds.push(done.publicationId);
    }
  }

  // Promos of publications that moved here: their publisher comes with them (audited on each promo's organization).
  const moved = movedPublicationIds.length
    ? await ispyDb(async (tx) => {
        const rows = await tx.promo.findMany({ where: { publicationRefId: { in: movedPublicationIds }, NOT: { publisherRefId: step.publisherId } }, select: { id: true, organizationId: true, publicationRefId: true } });
        if (rows.length) await tx.promo.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { publisherRefId: step.publisherId } });
        return rows;
      })
    : [];
  clearRegistryCache();

  const metadata = {
    publisherId: step.publisherId,
    createdPublisher: step.createdPublisher,
    unlinkedPublisherIds: step.unlinked,
    brands: step.brands,
    publicationsCreated: publications.created,
    publicationsLinked: publications.linked,
    publicationsMoved: publications.moved,
    promosMoved: moved.length,
  };
  await appendPlatformAudit({ actorId: input.actorId, action: "organization.publisher_linked", targetType: "organization", targetId: input.organizationId, metadata });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "organization.publisher_linked", targetType: "organization", targetId: input.organizationId, metadata });
  for (const p of moved) {
    await appendOrgAudit(p.organizationId, { actorId: input.actorId, action: "promo.registry_linked", targetType: "promo", targetId: p.id, metadata: { publisherId: step.publisherId, publicationId: p.publicationRefId, reason: "publication_moved" } }).catch(() => undefined);
  }
  return { ok: true, publisherId: step.publisherId, publisherName: step.publisherName, createdPublisher: step.createdPublisher, unlinked: step.unlinked, brands: step.brands, publications, promosMoved: moved.length };
}

/**
 * Unlink: the organization is no longer any publisher. Registry records stay where they are (nothing is deleted);
 * the next link (or the registry's own sync) moves them. Audited like a link.
 */
export async function unlinkOrganizationPublisher(input: { organizationId: string; actorId: string | null }): Promise<{ unlinked: string[] }> {
  const unlinked = await ispyDb(async (tx) => {
    const rows = await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: input.organizationId }, select: { id: true } });
    if (rows.length) await tx.ispyPublisher.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { linkedOrganizationId: null } });
    return rows.map((r) => r.id);
  });
  if (!unlinked.length) return { unlinked };
  clearRegistryCache();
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
