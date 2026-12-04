import { can } from "@pubcommand/core";
import { NOT_DRAFT_PROMO, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { ispyDb, type IspyTx } from "@/features/ispy/db";
import { mainBrain } from "@/features/main-brain/db";
import { MARKET_WHERE } from "@/features/promo-model/market";
import { reportingPerformance } from "@/features/promo-model/reporting-results";
import { MARKET_VISIBLE, ownerWhere } from "@/features/promo-model/visibility";
import type { BrainContext } from "@/features/brain/context";
import { BEST_PRACTICE_SOURCE, scopeWhere } from "../../../../../modules/knowledge/visibility";
import {
  asNiche,
  buildBrainMap,
  noteAccess,
  resultOfTier,
  type BrainMapData,
  type NoteRow,
  type PromoRow,
  type RegistryBrand,
  type RegistryGuru,
  type RegistryPublication,
  type RegistryPublisher,
} from "./build";

/** Caps that keep the map fast; the page says when rows were left out. */
export const MAX_NOTES = 8000;
export const MAX_PROMOS = 6000;
const MAX_MARKET_PROMOS = 1500;
const CONSOLE_SLUG = "pubcommand-console";

const PUBLISHER_SELECT = { id: true, name: true, aliases: true, parentId: true, type: true, feed: true, feeds: true, linkedOrganizationId: true, hideFromOtherOrgs: true } as const;
const PROMO_SELECT = {
  id: true,
  title: true,
  organizationId: true,
  publicationRefId: true,
  publisherRefId: true,
  promoType: true,
  isBestPerformer: true,
  ownership: true,
  promoCode: true,
  bucket: true,
  codes: { select: { codeKey: true } },
  guruLinks: { select: { guruId: true } },
} as const;

type PromoSelected = {
  id: string;
  title: string;
  organizationId: string;
  publicationRefId: string | null;
  publisherRefId: string | null;
  promoType: string | null;
  isBestPerformer: boolean;
  ownership: string;
  promoCode: string | null;
  bucket: string | null;
  codes: { codeKey: string }[];
  guruLinks: { guruId: string }[];
};

async function promoResults(promos: PromoSelected[]) {
  const tiers = await reportingPerformance(promos.filter((p) => p.ownership !== "external"));
  return (p: PromoSelected) => (p.ownership === "external" ? "market" : resultOfTier(tiers.get(p.id)?.tier, p.isBestPerformer));
}

async function loadGurus(tx: IspyTx, publicationIds: string[] | null): Promise<RegistryGuru[]> {
  const rows = await tx.ispyGuru.findMany({
    where: { isIgnored: false, ...(publicationIds ? { publications: { some: { publicationId: { in: publicationIds } } } } : {}) },
    select: { id: true, name: true, aliases: true, publisherId: true, publications: { select: { publicationId: true, role: true } } },
    orderBy: { name: "asc" },
  });
  return rows;
}

/** Console: the whole Master Brain, with which organizations hold each part. Platform staff only (the page checks). */
export async function loadMasterMap(): Promise<BrainMapData> {
  const registry = await ispyDb(async (tx) => {
    const [publishers, brands, publications, gurus, orgs, orgBrands] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: PUBLISHER_SELECT, orderBy: { name: "asc" } }),
      tx.ispyBrand.findMany({ where: { deletedAt: null }, select: { id: true, publisherId: true, name: true, aliases: true, linkedBrandId: true }, orderBy: { name: "asc" } }),
      tx.ispyPublication.findMany({
        where: { deletedAt: null },
        select: { id: true, publisherId: true, brandId: true, name: true, aliases: true, code: true, linkedOrganizationId: true },
        orderBy: { name: "asc" },
      }),
      loadGurus(tx, null),
      tx.organization.findMany({ where: { deletedAt: null, suspendedAt: null, slug: { not: CONSOLE_SLUG } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      tx.brand.findMany({ where: { organization: { suspendedAt: null, deletedAt: null } }, select: { id: true, organizationId: true, niche: true } }),
    ]);
    return { publishers, brands, publications, gurus, orgs, orgBrands };
  });

  const { promos, promoTotal, visibility } = await platformTx(async (tx) => {
    const where = { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null };
    const [promos, promoTotal] = await Promise.all([
      // draft-promos: `where` spreads NOT_DRAFT_PROMO
      tx.promo.findMany({ where, select: PROMO_SELECT, orderBy: { updatedAt: "desc" }, take: MAX_PROMOS }),
      // draft-promos: `where` spreads NOT_DRAFT_PROMO
      tx.promo.count({ where }),
    ]);
    // Effective visibility only for the promos on the map (the default is a per-row function).
    const ids = promos.map((p) => p.id);
    const visibility = ids.length
      ? await tx.$queryRaw<{ id: string; vis: string | null }[]>`
          SELECT id::text AS id, COALESCE(visibility, promo_default_visibility(id)) AS vis
          FROM promos WHERE id = ANY(${ids}::uuid[]) AND lifecycle <> 'draft'`
      : [];
    return { promos, promoTotal, visibility: new Map(visibility.map((v) => [v.id, v.vis])) };
  });
  const resultOf = await promoResults(promos);

  const { notes, noteTotal } = await mainBrain(async (tx) => {
    const where = { deletedAt: null };
    const [notes, noteTotal] = await Promise.all([
      tx.mainBrainNote.findMany({
        where,
        select: { id: true, title: true, folder: true, niche: true, originOrganizationId: true, originBrandId: true, pushScope: true, pushTargets: { select: { brandId: true, targetOrganizationId: true } } },
        orderBy: { updatedAt: "desc" },
        take: MAX_NOTES,
      }),
      tx.mainBrainNote.count({ where }),
    ]);
    return { notes, noteTotal };
  });

  const orgIds = registry.orgs.map((o) => o.id);
  const promoRows: PromoRow[] = promos.map((p) => {
    const vis = visibility.get(p.id);
    return {
      id: p.id,
      title: p.title,
      organizationId: p.organizationId,
      publicationRefId: p.publicationRefId,
      publisherRefId: p.publisherRefId,
      result: resultOf(p),
      type: p.promoType,
      guruIds: p.guruLinks.map((g) => g.guruId),
      href: `/promo-studio/${p.id}`,
      // Only market promos reach every organization; an owned "all" promo still depends on sharing settings.
      sharedWithAll: vis === "all" && p.ownership === "external",
      platformOnly: vis === "platform",
    };
  });
  const noteRows: NoteRow[] = notes.map((n) => ({
    id: n.id,
    title: n.title,
    folder: n.folder,
    niche: asNiche(n.niche),
    brandId: n.originBrandId,
    href: `/brain/${n.id}`,
    access: noteAccess({ niche: n.niche, pushScope: n.pushScope, targets: n.pushTargets.map((t) => ({ brandId: t.brandId, organizationId: t.targetOrganizationId })) }, registry.orgBrands, orgIds),
  }));

  return buildBrainMap({
    scope: "master",
    publishers: registry.publishers,
    brands: registry.brands,
    publications: registry.publications,
    gurus: registry.gurus,
    promos: promoRows,
    notes: noteRows,
    orgs: registry.orgs,
    brandOrg: new Map(registry.orgBrands.map((b) => [b.id, b.organizationId])),
    niches: ["finance", "health", "general"],
    registryHrefs: true,
    version: await masterMapVersion(),
    truncated: { notes: Math.max(0, noteTotal - notes.length), promos: Math.max(0, promoTotal - promos.length) },
  });
}

/**
 * An organization's map: the industry core and niches, its own registry publishers, brands and publications with their
 * gurus, its Brain notes (the brand scope's own and shared notes), its own promos and the market promos it may read,
 * with the competitor publishers those belong to. Publishers hidden from other organizations stay hidden. It never
 * names or counts the Master Brain.
 */
export async function loadOrgMap(ctx: BrainContext): Promise<BrainMapData> {
  const orgId = ctx.resolved.id;
  const db = tenantDb(orgId);
  const noteWhere = scopeWhere(ctx.brain);
  const promoWhere = await orgPromoWhere(ctx);
  const [notes, noteTotal, brands, own, ownTotal] = await Promise.all([
    db.knowledgePage.findMany({ where: noteWhere, select: { id: true, title: true, folder: true, brandId: true, source: true }, orderBy: { updatedAt: "desc" }, take: MAX_NOTES }),
    db.knowledgePage.count({ where: noteWhere }),
    db.brand.findMany({ select: { id: true, niche: true } }),
    // draft-promos: orgPromoWhere spreads NOT_DRAFT_PROMO
    promoWhere ? db.promo.findMany({ where: promoWhere, select: PROMO_SELECT, orderBy: { updatedAt: "desc" }, take: MAX_PROMOS }) : Promise.resolve([] as PromoSelected[]),
    // draft-promos: orgPromoWhere spreads NOT_DRAFT_PROMO
    promoWhere ? db.promo.count({ where: promoWhere }) : Promise.resolve(0),
  ]);
  const market = promoWhere
    ? await platformTx((tx) =>
        tx.promo.findMany({
          where: { ...MARKET_WHERE, organizationId: { not: orgId }, AND: [MARKET_VISIBLE] },
          select: PROMO_SELECT,
          orderBy: [{ performanceScore: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
          take: MAX_MARKET_PROMOS,
        }),
      )
    : [];
  const resultOf = await promoResults(own);

  const registry = await ispyDb(async (tx) => {
    const allPublishers = await tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: PUBLISHER_SELECT, orderBy: { name: "asc" } });
    const hidden = new Set(allPublishers.filter((p) => p.hideFromOtherOrgs && p.linkedOrganizationId !== orgId).map((p) => p.id));
    const promoPublications = [...own, ...market].map((p) => p.publicationRefId).filter((id): id is string => Boolean(id));
    const publications = await tx.ispyPublication.findMany({
      where: {
        deletedAt: null,
        OR: [{ linkedOrganizationId: orgId }, { publisher: { linkedOrganizationId: orgId } }, { id: { in: promoPublications } }],
      },
      select: { id: true, publisherId: true, brandId: true, name: true, aliases: true, code: true, linkedOrganizationId: true },
      orderBy: { name: "asc" },
    });
    const visiblePubs = publications.filter((p) => !hidden.has(p.publisherId));
    const wanted = new Set<string>([
      ...allPublishers.filter((p) => p.linkedOrganizationId === orgId).map((p) => p.id),
      ...visiblePubs.map((p) => p.publisherId),
      ...[...own, ...market].map((p) => p.publisherRefId).filter((id): id is string => Boolean(id)),
    ]);
    // Keep each wanted publisher's chain up to its group, so it sits in the right place.
    const byId = new Map(allPublishers.map((p) => [p.id, p]));
    for (const id of [...wanted]) {
      let cur = byId.get(id)?.parentId ? byId.get(byId.get(id)!.parentId!) : undefined;
      while (cur && !wanted.has(cur.id)) {
        wanted.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
    }
    const publishers = allPublishers.filter((p) => wanted.has(p.id) && !hidden.has(p.id));
    const keep = new Set(publishers.map((p) => p.id));
    const brandsRows = await tx.ispyBrand.findMany({
      where: { deletedAt: null, publisherId: { in: [...keep] } },
      select: { id: true, publisherId: true, name: true, aliases: true, linkedBrandId: true },
      orderBy: { name: "asc" },
    });
    const pubs = visiblePubs.filter((p) => keep.has(p.publisherId));
    // A hidden publisher's gurus stay hidden too (the same rule as registryForOrg).
    const gurus = (await loadGurus(tx, pubs.map((p) => p.id))).filter((g) => !g.publisherId || !hidden.has(g.publisherId));
    return { publishers, brands: brandsRows, publications: pubs, gurus };
  });

  const ownBrandIds = new Set(registry.brands.map((b) => b.linkedBrandId).filter(Boolean));
  const nicheOf = new Map(brands.map((b) => [b.id, asNiche(b.niche)]));
  const promoRow = (p: PromoSelected, isOwn: boolean): PromoRow => ({
    id: p.id,
    title: p.title,
    organizationId: p.organizationId,
    publicationRefId: p.publicationRefId,
    publisherRefId: p.publisherRefId,
    result: isOwn ? resultOf(p) : "market",
    type: p.promoType,
    guruIds: p.guruLinks.map((g) => g.guruId),
    href: isOwn ? `/promo-studio/${p.id}` : `/promo-studio/market/${p.id}`,
  });

  return buildBrainMap({
    scope: "org",
    publishers: registry.publishers as RegistryPublisher[],
    brands: registry.brands as RegistryBrand[],
    publications: registry.publications as RegistryPublication[],
    gurus: registry.gurus,
    promos: [...own.map((p) => promoRow(p, true)), ...market.map((p) => promoRow(p, false))],
    notes: notes.map((n) => ({
      id: n.id,
      title: n.title,
      folder: n.folder,
      niche: (n.brandId && nicheOf.get(n.brandId)) || "general",
      // Best practices belong to the niche, not to one of the organization's records.
      brandId: n.source === BEST_PRACTICE_SOURCE || !n.brandId || !ownBrandIds.has(n.brandId) ? null : n.brandId,
      href: `/knowledge/${n.id}`,
    })),
    niches: [...new Set(brands.map((b) => asNiche(b.niche)))],
    version: await orgMapVersion(ctx),
    truncated: { notes: Math.max(0, noteTotal - notes.length), promos: Math.max(0, ownTotal - own.length) },
  });
}

const stamp = (rows: { count: number; at: Date | null | undefined }[]) => rows.map((r) => `${r.count}.${r.at ? r.at.getTime() : 0}`).join("-");

/** Changes whenever a note, promo or registry record changes; cheap enough to poll. */
export async function masterMapVersion(): Promise<string> {
  const [registry, notes, promos] = await Promise.all([
    ispyDb((tx) =>
      Promise.all([
        tx.ispyPublisher.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyPublication.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyGuru.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyBrand.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
      ]),
    ),
    mainBrain((tx) => tx.mainBrainNote.aggregate({ _count: { _all: true }, _max: { updatedAt: true } })),
    platformTx((tx) => tx.promo.aggregate({ where: NOT_DRAFT_PROMO, _count: { _all: true }, _max: { updatedAt: true } })),
  ]);
  return stamp([...registry, notes, promos].map((a) => ({ count: a._count._all, at: a._max.updatedAt })));
}

/**
 * The organization's own promos this person may see on the map, or null when they may not see promos at all: the
 * same gate as the Promo Analyzer (module on, `promo.read`), and a member limited to one brand sees only its promos.
 */
async function orgPromoWhere(ctx: BrainContext): Promise<Prisma.PromoWhereInput | null> {
  if (!ctx.subject.entitledModuleIds.includes("promo-studio") || !can(ctx.subject, "promo.read", ctx.scope)) return null;
  const limitedTo = "membershipBrandId" in ctx.subject && ctx.subject.membershipBrandId ? ctx.subject.membershipBrandId : null;
  return { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, ...(limitedTo ? { brandId: { in: [limitedTo] } } : {}), AND: [await ownerWhere(ctx.resolved.id)] };
}

export async function orgMapVersion(ctx: BrainContext): Promise<string> {
  const db = tenantDb(ctx.resolved.id);
  const where = scopeWhere(ctx.brain);
  const promoWhere = await orgPromoWhere(ctx);
  const [noteCount, lastNote, promoCount, lastPromo, market, registry] = await Promise.all([
    db.knowledgePage.count({ where }),
    db.knowledgePage.findFirst({ where, select: { updatedAt: true }, orderBy: { updatedAt: "desc" } }),
    // draft-promos: orgPromoWhere spreads NOT_DRAFT_PROMO
    promoWhere ? db.promo.count({ where: promoWhere }) : Promise.resolve(0),
    // draft-promos: orgPromoWhere spreads NOT_DRAFT_PROMO
    promoWhere ? db.promo.findFirst({ where: promoWhere, select: { updatedAt: true }, orderBy: { updatedAt: "desc" } }) : Promise.resolve(null),
    promoWhere
      ? platformTx((tx) => tx.promo.aggregate({ where: { ...MARKET_WHERE, organizationId: { not: ctx.resolved.id }, AND: [MARKET_VISIBLE] }, _count: { _all: true }, _max: { updatedAt: true } }))
      : Promise.resolve(null),
    ispyDb((tx) =>
      Promise.all([
        tx.ispyPublisher.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyBrand.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyPublication.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        tx.ispyGuru.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
      ]),
    ),
  ]);
  return stamp([
    { count: noteCount, at: lastNote?.updatedAt },
    { count: promoCount, at: lastPromo?.updatedAt },
    { count: market?._count._all ?? 0, at: market?._max.updatedAt },
    ...registry.map((a) => ({ count: a._count._all, at: a._max.updatedAt })),
  ]);
}
