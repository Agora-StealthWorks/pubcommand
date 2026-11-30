import { tenantDb } from "@pubcommand/db";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { rawPrisma } from "@pubcommand/db";
import { cleanPubCode, matchSenderPublisher, matchVideoPublisher } from "../../../../../modules/intel/index";
import { ispyDb } from "../ispy/db";

/**
 * Who a captured video or email belongs to. Videos and emails share one
 * publisher list: iSpy's. Each is set to an iSpy publisher
 * (the same list iSpy keeps in the console). An internal publisher (one of
 * our own organizations: Oxford Group, Monument Traders Alliance…) can also
 * take the brand and the Publication Setup publication the promo is for; an
 * external publisher is just its name.
 *
 * Brands and publications of an organization are only offered to that
 * organization itself and to the admin console (VidRipper), never to other
 * organizations.
 */

export type PickerPublisher = {
  id: string;
  name: string;
  type: string;
  groupName: string | null;
  /** The organization whose brands and publications this viewer may pick from. Null for external publishers. */
  organizationId: string | null;
  /** Its linked brand, preselected when there is one. */
  brandId: string | null;
  /** External publishers: the names of its publications in iSpy, suggested when typing the publication. */
  publicationNames: string[];
};
export type PickerBrand = { id: string; name: string; organizationId: string };
export type PickerPublication = { id: string; name: string; code: string; brandId: string };
export type PublisherPicker = { publishers: PickerPublisher[]; brands: PickerBrand[]; publications: PickerPublication[] };

type ViewerScope = { organizationId: string; orgSlug: string };

export function isConsoleViewer(scope: ViewerScope): boolean {
  return scope.orgSlug === CONSOLE_ORG_SLUG;
}

type PublisherRow = {
  id: string;
  name: string;
  type: string;
  domains: string[];
  fromAddresses: string[];
  website: string | null;
  linkedOrganizationId: string | null;
  linkedBrandId: string | null;
  parent: { name: string; linkedOrganizationId: string | null } | null;
  children: { linkedOrganizationId: string | null }[];
  publications: { name: string; linkedOrganizationId: string | null; linkedBrandId: string | null }[];
};

async function publisherRows(scope: ViewerScope): Promise<PublisherRow[]> {
  const console = isConsoleViewer(scope);
  return ispyDb((tx) =>
    tx.ispyPublisher.findMany({
      where: {
        deletedAt: null,
        ...(console
          ? {}
          : {
              OR: [
                { hideFromOtherOrgs: false },
                { linkedOrganizationId: scope.organizationId },
                { publications: { some: { deletedAt: null, linkedOrganizationId: scope.organizationId } } },
              ],
            }),
      },
      orderBy: { name: "asc" },
      take: 1000,
      select: {
        id: true,
        name: true,
        type: true,
        domains: true,
        fromAddresses: true,
        website: true,
        linkedOrganizationId: true,
        linkedBrandId: true,
        parent: { select: { name: true, linkedOrganizationId: true } },
        children: { where: { deletedAt: null, linkedOrganizationId: { not: null } }, select: { linkedOrganizationId: true }, take: 1 },
        publications: { where: { deletedAt: null }, orderBy: { name: "asc" }, select: { name: true, linkedOrganizationId: true, linkedBrandId: true } },
      },
    }),
  );
}

/**
 * The PubCommand organization behind an internal publisher: its own link,
 * else one of its publications' (iSpy → Publications links a publication to
 * an organization and brand), else its group's or a member's. Only when this
 * viewer may see that organization's brands (the organization itself, or the
 * admin console).
 */
function linkedOrganization(row: PublisherRow): string | null {
  return (
    row.linkedOrganizationId ??
    row.publications.find((publication) => publication.linkedOrganizationId)?.linkedOrganizationId ??
    row.parent?.linkedOrganizationId ??
    row.children[0]?.linkedOrganizationId ??
    null
  );
}

function visibleOrganization(row: PublisherRow, scope: ViewerScope): string | null {
  const orgId = linkedOrganization(row);
  if (!orgId) return null;
  return isConsoleViewer(scope) || orgId === scope.organizationId ? orgId : null;
}

/** The brand an internal publisher is linked to, when there is exactly one (preselected in the picker). */
function linkedBrand(row: PublisherRow): string | null {
  if (row.linkedBrandId) return row.linkedBrandId;
  const brands = [...new Set(row.publications.map((publication) => publication.linkedBrandId).filter((id): id is string => Boolean(id)))];
  return brands.length === 1 ? brands[0]! : null;
}

/** Everything the publisher / brand / publication dropdowns need. */
export async function publisherPicker(scope: ViewerScope): Promise<PublisherPicker> {
  const rows = await publisherRows(scope);
  const publishers = rows.map((row) => {
    const organizationId = visibleOrganization(row, scope);
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      groupName: row.parent?.name ?? null,
      organizationId,
      brandId: organizationId ? linkedBrand(row) : null,
      publicationNames: organizationId ? [] : row.publications.map((publication) => publication.name).slice(0, 100),
    };
  });
  const orgIds = [...new Set(publishers.map((publisher) => publisher.organizationId).filter((id): id is string => Boolean(id)))];
  const brands: PickerBrand[] = [];
  const publications: PickerPublication[] = [];
  for (const orgId of orgIds) {
    const db = tenantDb(orgId);
    const [orgBrands, orgPubs] = await Promise.all([
      db.brand.findMany({ where: { organizationId: orgId }, orderBy: { name: "asc" }, select: { id: true, name: true, organizationId: true } }),
      db.calendarPublication.findMany({ where: { organizationId: orgId, deletedAt: null, active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, code: true, brandId: true } }),
    ]);
    brands.push(...orgBrands);
    publications.push(...orgPubs);
  }
  return { publishers, brands, publications };
}

export type PublisherAssignment = {
  ispyPublisherId: string | null;
  publisherName: string | null;
  publisherMatchedBy: string | null;
  assignedOrganizationId: string | null;
  assignedBrandId: string | null;
  assignedBrandName: string | null;
  assignedPublicationId: string | null;
  assignedPublicationName: string | null;
  assignedPublicationCode: string | null;
};

export const NO_PUBLISHER: PublisherAssignment = {
  ispyPublisherId: null,
  publisherName: null,
  publisherMatchedBy: null,
  assignedOrganizationId: null,
  assignedBrandId: null,
  assignedBrandName: null,
  assignedPublicationId: null,
  assignedPublicationName: null,
  assignedPublicationCode: null,
};

/** Check a picked publisher / brand / publication and turn it into the video's columns. */
export async function resolvePublisherAssignment(
  scope: ViewerScope,
  input: { publisherId: string; brandId: string; publicationId: string; publicationName?: string; publicationCode?: string },
): Promise<{ ok: true; value: PublisherAssignment } | { ok: false; error: string }> {
  if (!input.publisherId) return { ok: true, value: NO_PUBLISHER };
  const row = (await publisherRows(scope)).find((publisher) => publisher.id === input.publisherId);
  if (!row) return { ok: false, error: "Pick a publisher from the iSpy list." };
  const value: PublisherAssignment = { ...NO_PUBLISHER, ispyPublisherId: row.id, publisherName: row.name, publisherMatchedBy: "manual" };
  const orgId = visibleOrganization(row, scope);
  if (!orgId) {
    // Not one of our organizations: the publication and its pub code are typed (no Publication Setup to pick from).
    if (input.brandId || input.publicationId) return { ok: false, error: `${row.name} is not linked to a PubCommand organization: type the publication and pub code instead.` };
    const name = (input.publicationName ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const typedCode = (input.publicationCode ?? "").trim();
    const code = cleanPubCode(typedCode);
    if (typedCode && !code) return { ok: false, error: "A pub code is letters and digits (and - _), up to 20, e.g. WAR." };
    value.assignedPublicationName = name || null;
    value.assignedPublicationCode = code;
    return { ok: true, value };
  }
  if (!input.brandId) {
    if (input.publicationId) return { ok: false, error: "Pick the brand before the publication." };
    return { ok: true, value };
  }
  const db = tenantDb(orgId);
  const brand = await db.brand.findFirst({ where: { id: input.brandId, organizationId: orgId }, select: { id: true, name: true } });
  if (!brand) return { ok: false, error: `That brand does not belong to ${row.name}.` };
  value.assignedOrganizationId = orgId;
  value.assignedBrandId = brand.id;
  value.assignedBrandName = brand.name;
  if (input.publicationId) {
    const publication = await db.calendarPublication.findFirst({ where: { id: input.publicationId, brandId: brand.id, deletedAt: null }, select: { id: true, name: true, code: true } });
    if (!publication) return { ok: false, error: `That publication is not one of ${brand.name}'s.` };
    value.assignedPublicationId = publication.id;
    value.assignedPublicationName = publication.name;
    value.assignedPublicationCode = publication.code?.trim() || null;
  }
  return { ok: true, value };
}

/** The iSpy publisher whose domains or website the page is on, for a new capture. */
export async function matchPublisherForPage(scope: ViewerScope, pageUrl: string): Promise<PublisherAssignment | null> {
  const rows = await publisherRows(scope);
  const id = matchVideoPublisher(pageUrl, rows);
  const row = id ? rows.find((publisher) => publisher.id === id) : null;
  return row ? { ...NO_PUBLISHER, ispyPublisherId: row.id, publisherName: row.name, publisherMatchedBy: "website" } : null;
}

/** The viewer scope for background work, which knows only the organization id. */
export async function organizationScope(organizationId: string): Promise<ViewerScope> {
  const row = await rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return tx.organization.findUnique({ where: { id: organizationId }, select: { slug: true } });
  });
  return { organizationId, orgSlug: row?.slug ?? "" };
}

/** A matcher for a batch of emails: sender address or domain to the iSpy publisher's columns. */
export async function senderPublisherMatcher(organizationId: string): Promise<(fromAddress: string) => PublisherAssignment | null> {
  const rows = await publisherRows(await organizationScope(organizationId)).catch(() => [] as PublisherRow[]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (fromAddress) => {
    const match = matchSenderPublisher(fromAddress, rows);
    const row = match ? byId.get(match.id) : null;
    return row && match ? { ...NO_PUBLISHER, ispyPublisherId: row.id, publisherName: row.name, publisherMatchedBy: match.matchedBy } : null;
  };
}
