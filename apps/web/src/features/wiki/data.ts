import { rawPrisma, tenantDb } from "@pubcommand/db";
import { getBranding, getEditor, getEditors, getPublication, getPublications, type Editor, type Publication } from "../pubsetup/read";
import { approvedCounts, approvedForEditor, approvedForPublication, latestApproved } from "../testimonials/read";
import { matchPublication } from "../../../../../modules/pubsetup/brain";
import { OWNER_VISIBLE } from "../promo-model/visibility";
import { ispyDb } from "../ispy/db";
import { withPublicationTypes } from "../publication-types/store";

/**
 * The wiki's loaders. Publications, editors and branding come only from the
 * Publication Setup read API; testimonials only from Testimonials' approved read API.
 * Archived publications and editors are not shown.
 */

export async function wikiLists(organizationId: string, brandId: string) {
  const [setup, editors, counts] = await Promise.all([
    getPublications(organizationId, brandId),
    getEditors(organizationId, brandId),
    approvedCounts(organizationId, brandId),
  ]);
  // Each publication's type (Front-end, Back-end, Pro…) from its Publications registry record, read now: the wiki
  // gives each type its own section (groupByFunnel with `types`).
  const { publications, types } = await withPublicationTypes(setup);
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
    getEditors(organizationId, brandId),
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
    .map(({ id, title, promoType, promoStatus }) => ({ id, title, promoType, promoStatus }));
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
  const [publications, testimonials] = await Promise.all([getPublications(organizationId, brandId), approvedForEditor(organizationId, brandId, editor, 6)]);
  const pubs = slugMap(publications);
  const writes = editor.publications.map((p) => ({ ...p, pub: pubs.get(p.id) ?? null })).filter((p): p is typeof p & { pub: Publication } => Boolean(p.pub));
  return { editor, writes, testimonials, pubs };
}

/**
 * A publication's promos: those linked by id to the registry publication (ispy_publications) whose
 * linked_calendar_publication_id is this Publication Setup record, plus promos with no registry link
 * (publication_ref_id null) whose legacy product text the caller matches. The registry is a platform table, so the
 * linked ids are read under app.bypass_rls; the promos themselves through the tenant client.
 */
export async function publicationPromos(organizationId: string, brandId: string, calendarPublicationId: string) {
  const db = tenantDb(organizationId);
  const linked = await ispyDb((tx) => tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null }, select: { id: true } }));
  const base = { brandId, deletedAt: null, mergedIntoId: null, AND: [OWNER_VISIBLE] };
  const select = { id: true, title: true, product: true, publicationRefId: true, promoType: true, promoStatus: true, createdAt: true } as const;
  const [byId, byText] = await Promise.all([
    linked.length
      ? db.promo.findMany({ where: { ...base, publicationRefId: { in: linked.map((p) => p.id) } }, orderBy: { createdAt: "desc" }, take: 8, select })
      : Promise.resolve([]),
    db.promo.findMany({ where: { ...base, publicationRefId: null, product: { not: null } }, orderBy: { createdAt: "desc" }, take: 500, select }),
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
