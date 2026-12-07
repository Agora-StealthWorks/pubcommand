import { NOT_DRAFT_PROMO, rawPrisma, tenantDb } from "@pubcommand/db";
import { getBranding, getEditor, getEditors, getPublication, getPublications, type Editor, type Publication } from "../pubsetup/read";
import { approvedCounts, approvedForEditor, approvedForPublication, latestApproved } from "../testimonials/read";
import { matchPublication } from "../../../../../modules/pubsetup/brain";
import { OWNER_VISIBLE } from "../promo-model/visibility";
import { ispyDb } from "../ispy/db";
import { loadPublicationTypes } from "../publication-types/store";
import { isContributorOnly } from "../publications/guru-roles";

/**
 * The wiki's loaders. Publications, editors and branding come only from the
 * Publication Setup read API; testimonials only from Testimonials' approved read API.
 * Archived publications and editors are not shown, and neither are editors that are a contributor-only registry guru
 * (support staff seen in mail: the wiki lists editors, not contributors).
 */

/** Of these Publication Setup editors, the ones linked to a registry guru that is contributor-only (hidden in the wiki). */
export async function contributorEditorIds(editorIds: readonly string[]): Promise<Set<string>> {
  if (!editorIds.length) return new Set();
  const rows = await ispyDb((tx) =>
    tx.pubEditor.findMany({
      where: { id: { in: [...editorIds] }, ispyGuruId: { not: null } },
      select: { id: true, ispyGuru: { select: { publications: { where: { publication: { deletedAt: null } }, select: { role: true } } } } },
    }),
  );
  return new Set(rows.filter((r) => r.ispyGuru && isContributorOnly(r.ispyGuru.publications.map((p) => p.role))).map((r) => r.id));
}

/** The editors the wiki shows: contributor-only registry gurus left out. */
async function wikiEditors<T extends { id: string }>(editors: T[]): Promise<T[]> {
  const hidden = await contributorEditorIds(editors.map((e) => e.id));
  return hidden.size ? editors.filter((e) => !hidden.has(e.id)) : editors;
}

export async function wikiLists(organizationId: string, brandId: string) {
  const [publications, editors, counts, allTypes] = await Promise.all([
    getPublications(organizationId, brandId),
    getEditors(organizationId, brandId).then(wikiEditors),
    approvedCounts(organizationId, brandId),
    loadPublicationTypes(),
  ]);
  // Each publication carries its Pub type from its Publications registry record (getPublications): the wiki gives
  // each type its own section (groupByFunnel with `types`, the list's order and names).
  const types = allTypes.map((t) => ({ key: t.key, label: t.label }));
  return { publications, editors, counts, types };
}

export async function wikiHome(organizationId: string, brandId: string, options: { testimonials: boolean }) {
  const [lists, latest] = await Promise.all([
    wikiLists(organizationId, brandId),
    options.testimonials ? latestApproved(organizationId, brandId, 4) : Promise.resolve({ items: [], total: 0 }),
  ]);
  return { ...lists, latest };
}

/** Publication slugs by id, so an editor's publications can link to their wiki pages. */
function slugMap(publications: readonly Publication[]): Map<string, Publication> {
  return new Map(publications.map((p) => [p.id, p]));
}

export async function wikiPublication(organizationId: string, brandId: string, ref: string, options: { calendar: boolean; promos: boolean }) {
  const pub = await getPublication(organizationId, brandId, ref);
  if (!pub || pub.archived) return null;
  const db = tenantDb(organizationId);
  const today = new Date();
  const [branding, editors, testimonials, issues, promoRows, allPubs] = await Promise.all([
    getBranding(organizationId, pub.id),
    getEditors(organizationId, brandId).then(wikiEditors),
    approvedForPublication(organizationId, brandId, pub.id, 6),
    options.calendar
      ? db.calendarIssue.findMany({
          where: { brandId, publicationCode: pub.code, deletedAt: null, mailDate: { lte: today } },
          orderBy: [{ mailDate: "desc" }],
          take: 6,
          select: { id: true, title: true, mailDate: true, status: true, issueType: true },
        })
      : Promise.resolve([]),
    options.promos ? publicationPromos(organizationId, brandId, pub.id) : Promise.resolve([]),
    options.promos ? getPublications(organizationId, brandId) : Promise.resolve([]),
  ]);
  const videoRows = options.promos ? await assignedVideos(pub.id) : [];
  const byId = new Map(editors.map((e) => [e.id, e]));
  const team = pub.editors.map((ref) => ({ ...ref, editor: byId.get(ref.id) ?? null })).filter((x): x is typeof x & { editor: Editor } => Boolean(x.editor));
  // Linked promos are this publication's by id; a promo with no registry link falls back to its old product text.
  const promos = promoRows
    .filter((p) => p.publicationRefId !== null || matchPublication(p.product, allPubs)?.id === pub.id)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 8)
    // This organization's own promo opens its record; one kept elsewhere (the console) opens read-only.
    .map(({ id, title, promoType, promoStatus, organizationId: owner }) => ({
      id, title, promoType, promoStatus,
      href: owner === organizationId ? `/promo-studio/${id}` : `/promo-studio/shared/${id}`,
    }));
  const shown = new Set(promos.map((p) => p.id));
  // Video promos (VidRipper) set to this publication, from this brand's iSpy or the admin console.
  // A video captured in this brand links to its promo or video page; one captured elsewhere links to the page it was captured from.
  const videos = videoRows
    .filter((video) => !(video.analyzerPromoId && shown.has(video.analyzerPromoId)))
    .slice(0, 8)
    .map((video) => {
      const local = video.organizationId === organizationId && video.brandId === brandId;
      return {
        id: video.id,
        title: video.headline ?? video.title ?? video.url,
        publisherName: video.publisherName,
        capturedAt: video.createdAt,
        href: local ? (video.analyzerPromoId ? `/promo-studio/${video.analyzerPromoId}` : `/vidripper/${video.id}`) : video.url,
        external: !local,
      };
    });
  return { pub, branding, team, testimonials, issues, promos, videos };
}

export async function wikiEditor(organizationId: string, brandId: string, ref: string) {
  const editor = await getEditor(organizationId, brandId, ref);
  if (!editor || editor.archived) return null;
  if ((await contributorEditorIds([editor.id])).size) return null;
  const [publications, testimonials] = await Promise.all([getPublications(organizationId, brandId), approvedForEditor(organizationId, brandId, editor, 6)]);
  const pubs = slugMap(publications);
  const writes = editor.publications.map((p) => ({ ...p, pub: pubs.get(p.id) ?? null })).filter((p): p is typeof p & { pub: Publication } => Boolean(p.pub));
  return { editor, writes, testimonials, pubs };
}

/**
 * A publication's promos: those linked by id to the registry publication (ispy_publications) whose
 * linked_calendar_publication_id is this Publication Setup record, plus this brand's promos with no registry link
 * (publication_ref_id null) whose legacy product text the caller matches. Linked promos are this brand's own, or
 * ones PubCommand staff captured (ownership external, e.g. in the admin console) when the registry publication (else
 * its publisher) is linked to this organization: the same rule as the Promo Directory, so every link opens. Those
 * are read across organizations under app.bypass_rls, never a "Platform admins only" one; `organizationId` /
 * `brandId` say where each lives.
 */
export async function publicationPromos(organizationId: string, brandId: string, calendarPublicationId: string) {
  const db = tenantDb(organizationId);
  const linked = await ispyDb((tx) =>
    tx.ispyPublication.findMany({
      where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null },
      select: { id: true, linkedOrganizationId: true, publisher: { select: { linkedOrganizationId: true } } },
    }),
  );
  // Registry publications of this organization: staff captures of these are its own.
  const ours = linked.filter((p) => (p.linkedOrganizationId ?? p.publisher.linkedOrganizationId) === organizationId).map((p) => p.id);
  const live = { deletedAt: null, mergedIntoId: null, AND: [OWNER_VISIBLE] };
  const select = { id: true, organizationId: true, brandId: true, ownership: true, title: true, product: true, publicationRefId: true, promoType: true, promoStatus: true, createdAt: true } as const;
  const [byId, byText] = await Promise.all([
    linked.length
      ? ispyDb((tx) =>
          tx.promo.findMany({
            where: {
              ...NOT_DRAFT_PROMO,
              ...live,
              organization: { deletedAt: null },
              OR: [
                { organizationId, brandId, publicationRefId: { in: linked.map((p) => p.id) } },
                ...(ours.length ? [{ ownership: "external", organizationId: { not: organizationId }, publicationRefId: { in: ours } }] : []),
              ],
            },
            orderBy: { createdAt: "desc" },
            take: 8,
            select,
          }),
        )
      : Promise.resolve([]),
    db.promo.findMany({ where: { ...NOT_DRAFT_PROMO, ...live, brandId, publicationRefId: null, product: { not: null } }, orderBy: { createdAt: "desc" }, take: 500, select }),
  ]);
  return [...byId, ...byText];
}

/** Captured videos assigned to a publication. Videos can be captured in the admin console, so this reads across organizations (titles and links only). */
async function assignedVideos(publicationId: string) {
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return tx.intelVideo.findMany({
      where: { assignedPublicationId: publicationId, deletedAt: null, status: "DONE" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, organizationId: true, brandId: true, title: true, headline: true, url: true, publisherName: true, analyzerPromoId: true, createdAt: true },
    });
  });
}
