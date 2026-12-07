import { NOT_DRAFT_PROMO, type Prisma } from "@pubcommand/db";
import { revalidateTag, unstable_cache } from "next/cache";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { publisherFeeds } from "../../../../../modules/ispy/index";
import { ispyDb, type IspyTx } from "../ispy/db";
import { enrichRows } from "../promo-model/directory";
import { bucketOf } from "../promo-model/pipeline";
import type { DirectoryRow } from "../promo-model/directory-core";
import { editorsFirst, isContributorOnly, normalizeGuruRole, type GuruRole } from "./guru-roles";
import {
  countMap, guruNames, mainEditorId, sumOver,
  type BrandRow, type GuruRow, type OrgRef, type PublicationRow, type PublisherRow, type Ref,
} from "./records-core";

export * from "./records-core";

/**
 * Publication records (console → Publications): the directories (Publishers, Brands, Publications, Gurus) and one
 * profile per record. Reads only, all through ispyDb (registry tables are platform tables; promos are read across
 * organizations, which only the console may do). Every list is bounded: counts come from groupBy / count, and the
 * recent emails and promos are the newest RECENT of each.
 */

/** How many recent emails and promos a profile lists. */
export const RECENT = 20;
/** Guru byline matches on ispy_emails.gurus only look this far back (the column has no index; feed + date does). */
export const GURU_NAME_DAYS = 90;
/** Guru email counts stop at this many (shown as "10,000+"). */
export const GURU_EMAIL_CAP = 10_000;

/** A promo that counts: not deleted, not merged into another, and not the console's copy of another organization's promo. */
const LIVE_PROMO = { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, copiedFromId: null } as const;

/** groupBy rows → count per key. */
const counted = <K extends string>(rows: readonly ({ _count: { _all: number } } & Record<K, string | null>)[], key: K) => countMap(rows.map((r) => ({ key: r[key], n: r._count._all })));

async function orgIndex(tx: IspyTx) {
  const [orgs, brands] = await Promise.all([
    tx.organization.findMany({ where: { deletedAt: null }, select: { id: true, name: true, slug: true } }),
    tx.brand.findMany({ select: { id: true, name: true, organizationId: true } }),
  ]);
  return { orgById: new Map(orgs.map((o) => [o.id, o])), brandById: new Map(brands.map((b) => [b.id, b])) };
}

export type RecordDirectory = {
  publishers: PublisherRow[];
  brands: BrandRow[];
  publications: PublicationRow[];
  gurus: GuruRow[];
  /** Every live publisher, for the Publisher filter. */
  publisherOptions: Ref[];
  feeds: string[];
  types: string[];
};

/** Cache tag of the directories' data: cleared on every registry write (clearRecordDirectoryCache). */
export const RECORD_DIRECTORY_TAG = "publication-records";
/** The directories' counts are cached this long (seconds); a registry write clears them sooner. */
export const RECORD_DIRECTORY_TTL = 300;

const cachedDirectory = unstable_cache(() => readRecordDirectory(), ["publication-records-directory"], { revalidate: RECORD_DIRECTORY_TTL, tags: [RECORD_DIRECTORY_TAG] });

/**
 * The directories' data, cached for RECORD_DIRECTORY_TTL seconds (counts scan the emails and promos). Outside a
 * Next.js request (jobs, tests) it reads directly.
 */
export async function loadRecordDirectory(): Promise<RecordDirectory> {
  try {
    return await cachedDirectory();
  } catch {
    return readRecordDirectory();
  }
}

/** Drop the cached directories (after a registry write). Safe outside a request. */
export function clearRecordDirectoryCache(): void {
  try {
    revalidateTag(RECORD_DIRECTORY_TAG);
  } catch {
    // Outside a request: nothing is cached.
  }
}

/** Every live registry record with its counts: the four directories filter this in memory (a few hundred rows). */
export async function readRecordDirectory(): Promise<RecordDirectory> {
  return ispyDb(async (tx) => {
    const [publishers, brands, publications, gurus, guruPubs, guruLists, orgs] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true, type: true, feed: true, feeds: true, domains: true, parentId: true, linkedOrganizationId: true } }),
      tx.ispyBrand.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true, publisherId: true, linkedBrandId: true } }),
      tx.ispyPublication.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true, code: true, funnel: true, publisherId: true, brandId: true, linkedOrganizationId: true, linkedCalendarPublicationId: true } }),
      // Removed (ignored) gurus are not in the directories; Manage gurus still lists them.
      tx.ispyGuru.findMany({ where: { isIgnored: false }, select: { id: true, name: true, aliases: true, feed: true, publisherId: true, publisherSource: true } }),
      tx.ispyGuruPublication.findMany({ select: { guruId: true, publicationId: true, role: true } }),
      tx.ispyGuruList.findMany({ where: { isIgnored: false }, select: { guruId: true, listId: true } }),
      orgIndex(tx),
    ]);
    const calIds = publications.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
    const [cals, leads, ePub, ePubn, eList, pPub, pPubn, pGuru] = await Promise.all([
      calIds.length ? tx.calendarPublication.findMany({ where: { id: { in: calIds } }, select: { id: true, status: true, deletedAt: true } }) : [],
      // Publication Setup lead editors who are registry gurus: a publication's main editor (mainEditorId).
      calIds.length
        ? tx.pubPublicationEditor.findMany({ where: { publicationId: { in: calIds }, role: "lead", editor: { ispyGuruId: { not: null }, deletedAt: null } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { publicationId: true, editor: { select: { ispyGuruId: true } } } })
        : [],
      tx.ispyEmail.groupBy({ by: ["publisherId"], where: { publisherId: { not: null } }, _count: { _all: true } }),
      tx.ispyEmail.groupBy({ by: ["publicationId"], where: { publicationId: { not: null } }, _count: { _all: true } }),
      tx.ispyEmail.groupBy({ by: ["listId"], where: { listId: { not: null } }, _count: { _all: true } }),
      tx.promo.groupBy({ by: ["publisherRefId"], where: { ...LIVE_PROMO, publisherRefId: { not: null } }, _count: { _all: true } }),
      tx.promo.groupBy({ by: ["publicationRefId"], where: { ...LIVE_PROMO, publicationRefId: { not: null } }, _count: { _all: true } }),
      tx.promoGuru.groupBy({ by: ["guruId"], where: { promo: LIVE_PROMO }, _count: { _all: true } }),
    ]);
    const emailsByPublisher = counted(ePub, "publisherId");
    const emailsByPublication = counted(ePubn, "publicationId");
    const emailsByList = counted(eList, "listId");
    const promosByPublisher = counted(pPub, "publisherRefId");
    const promosByPublication = counted(pPubn, "publicationRefId");
    const promosByGuru = counted(pGuru, "guruId");

    const { orgById, brandById } = orgs;
    const orgRef = (id: string | null | undefined): OrgRef | null => (id ? (orgById.get(id) ?? null) : null);
    const publisherById = new Map(publishers.map((p) => [p.id, p]));
    const livePubs = publications.filter((p) => publisherById.has(p.publisherId));
    const liveBrands = brands.filter((b) => publisherById.has(b.publisherId));
    const pubById = new Map(livePubs.map((p) => [p.id, p]));
    const calById = new Map(cals.map((c) => [c.id, c]));
    // Gurus counted on publishers, brands and publications: editors only. Contributors (support staff used for email
    // attribution) and removed gurus never count as gurus.
    const liveGuruIds = new Set(gurus.map((g) => g.id));
    const editorsOfPub = new Map<string, Set<string>>();
    const pubsOfGuru = new Map<string, string[]>();
    const roleOf = new Map<string, GuruRole>();
    for (const gp of guruPubs) {
      if (!pubById.has(gp.publicationId) || !liveGuruIds.has(gp.guruId)) continue;
      const role = normalizeGuruRole(gp.role);
      roleOf.set(`${gp.guruId}:${gp.publicationId}`, role);
      if (role === "editor") (editorsOfPub.get(gp.publicationId) ?? editorsOfPub.set(gp.publicationId, new Set()).get(gp.publicationId)!).add(gp.guruId);
      (pubsOfGuru.get(gp.guruId) ?? pubsOfGuru.set(gp.guruId, []).get(gp.guruId)!).push(gp.publicationId);
    }
    // Each publication's main editor (the Editor column): its name is read from the guru record, never copied.
    const guruById = new Map(gurus.map((g) => [g.id, g]));
    const leadsOfCal = new Map<string, string[]>();
    for (const l of leads) if (l.editor.ispyGuruId) (leadsOfCal.get(l.publicationId) ?? leadsOfCal.set(l.publicationId, []).get(l.publicationId)!).push(l.editor.ispyGuruId);
    const linksOfPub = new Map<string, { guruId: string; name: string; role: GuruRole }[]>();
    for (const [key, role] of roleOf) {
      const [guruId, publicationId] = key.split(":") as [string, string];
      (linksOfPub.get(publicationId) ?? linksOfPub.set(publicationId, []).get(publicationId)!).push({ guruId, name: guruById.get(guruId)!.name, role });
    }
    const editorOf = (p: { id: string; linkedCalendarPublicationId: string | null }): Ref | null => {
      const id = mainEditorId(linksOfPub.get(p.id) ?? [], p.linkedCalendarPublicationId ? (leadsOfCal.get(p.linkedCalendarPublicationId) ?? []) : []);
      const guru = id ? guruById.get(id) : undefined;
      return guru ? { id: guru.id, name: guru.name } : null;
    };
    const contributorOnly = new Set(gurus.filter((g) => isContributorOnly((pubsOfGuru.get(g.id) ?? []).map((pid) => roleOf.get(`${g.id}:${pid}`)))).map((g) => g.id));
    const listsOfGuru = new Map<string, string[]>();
    for (const gl of guruLists) (listsOfGuru.get(gl.guruId) ?? listsOfGuru.set(gl.guruId, []).get(gl.guruId)!).push(gl.listId);
    const gurusOf = (pubIds: string[], extra: string[] = []) => new Set([...extra.filter((id) => !contributorOnly.has(id)), ...pubIds.flatMap((id) => [...(editorsOfPub.get(id) ?? [])])]);
    const ref = (p: { id: string; name: string }): Ref => ({ id: p.id, name: p.name });
    const publisherOrg = (publisherId: string) => orgRef(publisherById.get(publisherId)?.linkedOrganizationId);

    const publisherRows: PublisherRow[] = publishers.map((p) => {
      const pubs = livePubs.filter((x) => x.publisherId === p.id);
      const own = gurus.filter((g) => g.publisherId === p.id).map((g) => g.id);
      const parent = p.parentId ? publisherById.get(p.parentId) : undefined;
      return {
        kind: "publisher",
        id: p.id,
        name: p.name,
        aliases: [...p.aliases, ...p.domains],
        codes: pubs.map((x) => x.code).filter((c): c is string => Boolean(c)),
        feed: p.feed,
        niches: publisherFeeds(p),
        type: p.type,
        types: [p.type],
        publisherIds: [p.id],
        org: orgRef(p.linkedOrganizationId),
        parent: parent ? ref(parent) : null,
        domains: p.domains,
        counts: {
          brands: liveBrands.filter((b) => b.publisherId === p.id).length,
          publications: pubs.length,
          gurus: gurusOf(pubs.map((x) => x.id), own).size,
          emails: emailsByPublisher.get(p.id) ?? 0,
          promos: promosByPublisher.get(p.id) ?? 0,
        },
      };
    });

    const brandRows: BrandRow[] = liveBrands.map((b) => {
      const publisher = publisherById.get(b.publisherId)!;
      const pubIds = livePubs.filter((x) => x.brandId === b.id).map((x) => x.id);
      const pc = b.linkedBrandId ? brandById.get(b.linkedBrandId) : undefined;
      return {
        kind: "brand",
        id: b.id,
        name: b.name,
        aliases: b.aliases,
        codes: pubIds.map((id) => pubById.get(id)?.code).filter((c): c is string => Boolean(c)),
        feed: publisher.feed,
        types: [publisher.type],
        publisherIds: [publisher.id],
        org: orgRef(pc?.organizationId) ?? publisherOrg(publisher.id),
        publisher: ref(publisher),
        linkedBrand: pc ? ref(pc) : null,
        counts: { publications: pubIds.length, gurus: gurusOf(pubIds).size, emails: sumOver(emailsByPublication, pubIds), promos: sumOver(promosByPublication, pubIds) },
      };
    });

    const brandNameById = new Map(liveBrands.map((b) => [b.id, b.name]));
    const publicationRows: PublicationRow[] = livePubs.map((p) => {
      const publisher = publisherById.get(p.publisherId)!;
      const cal = p.linkedCalendarPublicationId ? calById.get(p.linkedCalendarPublicationId) : undefined;
      return {
        kind: "publication",
        id: p.id,
        name: p.name,
        aliases: p.aliases,
        codes: p.code ? [p.code] : [],
        code: p.code,
        funnel: p.funnel,
        feed: publisher.feed,
        types: [publisher.type],
        publisherIds: [publisher.id],
        org: orgRef(p.linkedOrganizationId) ?? publisherOrg(publisher.id),
        publisher: ref(publisher),
        brand: p.brandId && brandNameById.has(p.brandId) ? { id: p.brandId, name: brandNameById.get(p.brandId)! } : null,
        setupStatus: cal ? (cal.deletedAt ? "deleted" : cal.status) : null,
        editor: editorOf(p),
        counts: { gurus: editorsOfPub.get(p.id)?.size ?? 0, emails: emailsByPublication.get(p.id) ?? 0, promos: promosByPublication.get(p.id) ?? 0 },
      };
    });

    const guruRows: GuruRow[] = gurus.map((g) => {
      const pubIds = pubsOfGuru.get(g.id) ?? [];
      const pubs = pubIds.map((id) => pubById.get(id)!).filter(Boolean);
      const publisherIds = [...new Set([g.publisherId, ...pubs.map((p) => p.publisherId)].filter((id): id is string => Boolean(id && publisherById.has(id))))];
      const main = g.publisherId ? publisherById.get(g.publisherId) : undefined;
      const roles = pubs.map((p) => roleOf.get(`${g.id}:${p.id}`) ?? "contributor");
      return {
        kind: "guru",
        id: g.id,
        name: g.name,
        aliases: g.aliases,
        codes: pubs.map((p) => p.code).filter((c): c is string => Boolean(c)),
        feed: g.feed,
        types: [...new Set(publisherIds.map((id) => publisherById.get(id)!.type))],
        publisherIds,
        org: main ? orgRef(main.linkedOrganizationId) : null,
        publisher: main ? ref(main) : null,
        publications: pubs.map((p, i) => ({ ...ref(p), role: roles[i]! })),
        contributorOnly: isContributorOnly(roles),
        publisherSource: g.publisherSource,
        // Publications it edits (its contributor links do not count).
        counts: { publications: roles.filter((r) => r === "editor").length, emails: sumOver(emailsByList, listsOfGuru.get(g.id) ?? []), promos: promosByGuru.get(g.id) ?? 0 },
      };
    });

    return {
      publishers: publisherRows,
      brands: brandRows,
      publications: publicationRows,
      gurus: guruRows,
      publisherOptions: publishers.map(ref).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })),
      feeds: [...new Set([...publishers.map((p) => p.feed), ...gurus.map((g) => g.feed)])].sort(),
      types: [...new Set(publishers.map((p) => p.type))].sort(),
    };
  }, { timeout: 60_000 });
}

// ── Emails and promos on a profile ────────────────────────────────────────────────────────────────────────────────

export type RecentEmail = { id: string; subject: string; receivedAt: Date; emailType: string; fromName: string | null; list: Ref | null; publication: Ref | null };

/** Profile options: `recent` is how many recent emails and promos to list (0: counts only, as Brain notes need). */
export type ProfileOptions = { recent?: number };

async function recentEmails(tx: IspyTx, where: Prisma.IspyEmailWhereInput, take = RECENT): Promise<{ count: number; recent: RecentEmail[] }> {
  const [count, rows] = await Promise.all([
    tx.ispyEmail.count({ where }),
    take ? tx.ispyEmail.findMany({ where, orderBy: { receivedAt: "desc" }, take, select: { id: true, subject: true, receivedAt: true, emailType: true, fromName: true, listId: true, publicationId: true } }) : [],
  ]);
  return { count, recent: await emailRefs(tx, rows) };
}

async function emailRefs(tx: IspyTx, rows: { id: string; subject: string; receivedAt: Date; emailType: string; fromName: string | null; listId: string | null; publicationId: string | null }[]): Promise<RecentEmail[]> {
  const listIds = [...new Set(rows.map((r) => r.listId).filter((x): x is string => Boolean(x)))];
  const pubIds = [...new Set(rows.map((r) => r.publicationId).filter((x): x is string => Boolean(x)))];
  const [lists, pubs] = await Promise.all([
    listIds.length ? tx.ispyList.findMany({ where: { id: { in: listIds } }, select: { id: true, name: true } }) : [],
    pubIds.length ? tx.ispyPublication.findMany({ where: { id: { in: pubIds } }, select: { id: true, name: true } }) : [],
  ]);
  const listById = new Map(lists.map((l) => [l.id, l]));
  const pubById = new Map(pubs.map((p) => [p.id, p]));
  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    receivedAt: r.receivedAt,
    emailType: r.emailType,
    fromName: r.fromName,
    list: r.listId ? (listById.get(r.listId) ?? null) : null,
    publication: r.publicationId ? (pubById.get(r.publicationId) ?? null) : null,
  }));
}

/** A promo on a profile: the Promo Directory's row (tier, prediction band, mail date; never money) and where it lives. */
export type ProfilePromo = DirectoryRow & { organization: OrgRef | null; ownership: string };

type PromoBase = Parameters<typeof enrichRows>[0][number];

const PROMO_SELECT = {
  id: true, title: true, publisher: true, gurus: true, product: true, promoCode: true, bucket: true, bucketSource: true, promoType: true, ownership: true,
  mailMonth: true, runStartDate: true, currentPredictionId: true, createdAt: true, organizationId: true,
  codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, take: 1, select: { code: true, codeKey: true } },
} as const;

/** The promos matching `where` (live ones only): how many, and the newest RECENT, enriched like the Promo Directory. */
async function recentPromos(where: Prisma.PromoWhereInput, take = RECENT): Promise<{ count: number; recent: ProfilePromo[] }> {
  const full = { ...where, ...LIVE_PROMO };
  const { count, rows, orgs } = await ispyDb(async (tx) => {
    // draft-promos: `full` spreads LIVE_PROMO, which leaves drafts out
    const [count, rows] = await Promise.all([tx.promo.count({ where: full }), take ? tx.promo.findMany({ where: full, orderBy: { createdAt: "desc" }, take, select: PROMO_SELECT }) : []]);
    const orgIds = [...new Set(rows.map((r) => r.organizationId))];
    const orgs = orgIds.length ? await tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, slug: true } }) : [];
    return { count, rows, orgs };
  });
  const base: PromoBase[] = rows.map((r) => {
    const creative = r.codes[0];
    const raw = creative?.code ?? ((r.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).find(Boolean) || null);
    return {
      id: r.id,
      scope: r.ownership === "internal" ? "ours" : "market",
      title: r.title,
      gurus: r.gurus,
      publisher: r.publisher,
      publication: r.product?.trim() || null,
      creativeCode: raw,
      bucket: bucketOf(r),
      promoType: r.promoType,
      createdAt: r.createdAt.toISOString(),
      codeKey: creative?.codeKey ?? promoCodeKeys(r.promoCode)[0] ?? null,
      codeKeys: [...new Set([creative?.codeKey, ...promoCodeKeys(r.promoCode)].filter((k): k is string => Boolean(k)))],
      predictionId: r.currentPredictionId,
      mailMonth: r.mailMonth,
      runStartDate: r.runStartDate,
    };
  });
  const enriched = base.length ? await enrichRows(base) : [];
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const meta = new Map(rows.map((r) => [r.id, { organization: orgById.get(r.organizationId) ?? null, ownership: r.ownership }]));
  return { count, recent: enriched.map((row) => ({ ...row, ...meta.get(row.id)! })) };
}

// ── Profiles ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A guru on a profile: its role on the profile's publications, and whether it is a contributor everywhere. */
export type ProfileGuru = Ref & { aliases: string[]; role?: GuruRole; contributorOnly: boolean };
export type ProfilePublication = Ref & { code: string | null; funnel: string | null; brand: Ref | null; setupStatus: string | null; gurus: number };

async function publicationList(tx: IspyTx, where: Prisma.IspyPublicationWhereInput): Promise<ProfilePublication[]> {
  const pubs = await tx.ispyPublication.findMany({
    where: { ...where, deletedAt: null },
    orderBy: { name: "asc" },
    take: 500,
    select: { id: true, name: true, code: true, funnel: true, linkedCalendarPublicationId: true, brand: { select: { id: true, name: true, deletedAt: true } }, _count: { select: { gurus: { where: { role: "editor", guru: { isIgnored: false } } } } } },
  });
  const calIds = pubs.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
  const cals = calIds.length ? await tx.calendarPublication.findMany({ where: { id: { in: calIds } }, select: { id: true, status: true, deletedAt: true } }) : [];
  const calById = new Map(cals.map((c) => [c.id, c]));
  return pubs.map((p) => {
    const cal = p.linkedCalendarPublicationId ? calById.get(p.linkedCalendarPublicationId) : undefined;
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      funnel: p.funnel,
      brand: p.brand && !p.brand.deletedAt ? { id: p.brand.id, name: p.brand.name } : null,
      setupStatus: cal ? (cal.deletedAt ? "deleted" : cal.status) : null,
      gurus: p._count.gurus,
    };
  });
}

/** Gurus of these publications (with their role there) plus extra guru ids (a publisher's own gurus): editors first, then by name. */
async function guruList(tx: IspyTx, publicationIds: string[], extraWhere?: Prisma.IspyGuruWhereInput): Promise<ProfileGuru[]> {
  const or: Prisma.IspyGuruWhereInput[] = [];
  if (publicationIds.length) or.push({ publications: { some: { publicationId: { in: publicationIds } } } });
  if (extraWhere) or.push(extraWhere);
  if (!or.length) return [];
  const gurus = await tx.ispyGuru.findMany({
    where: { OR: or, isIgnored: false },
    orderBy: { name: "asc" },
    take: 500,
    select: { id: true, name: true, aliases: true, publications: { where: { publication: { deletedAt: null } }, select: { publicationId: true, role: true } } },
  });
  const wanted = new Set(publicationIds);
  return editorsFirst(
    gurus.map((g) => {
      // Its role here: editor when it edits any of these publications.
      const here = g.publications.filter((p) => wanted.has(p.publicationId)).map((p) => normalizeGuruRole(p.role));
      const role = here.length ? (here.includes("editor") ? "editor" : "contributor") : undefined;
      return { id: g.id, name: g.name, aliases: g.aliases, contributorOnly: isContributorOnly(g.publications.map((p) => p.role)), ...(role ? { role } : {}) };
    }),
  );
}

export type LinkedOrganization = OrgRef & { brands: Ref[]; setupRecords: number };

async function linkedOrganization(tx: IspyTx, organizationId: string | null): Promise<LinkedOrganization | null> {
  if (!organizationId) return null;
  const org = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true, name: true, slug: true, brands: { orderBy: { name: "asc" }, select: { id: true, name: true } } } });
  if (!org) return null;
  const setupRecords = await tx.calendarPublication.count({ where: { organizationId, deletedAt: null } });
  return { id: org.id, name: org.name, slug: org.slug, brands: org.brands, setupRecords };
}

export type PublisherProfile = {
  publisher: { id: string; name: string; aliases: string[]; type: string; feed: string; feeds: string[]; domains: string[]; fromAddresses: string[]; website: string | null; notes: string | null; hideFromOtherOrgs: boolean };
  parent: Ref | null;
  children: Ref[];
  organization: LinkedOrganization | null;
  brands: (Ref & { aliases: string[]; linkedBrand: Ref | null; publications: number })[];
  publications: ProfilePublication[];
  gurus: ProfileGuru[];
  lists: number;
  emails: { count: number; recent: RecentEmail[] };
  promos: { count: number; recent: ProfilePromo[] };
};

export async function loadPublisherProfile(id: string, opts: ProfileOptions = {}): Promise<PublisherProfile | null> {
  const data = await ispyDb(async (tx) => {
    const p = await tx.ispyPublisher.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true, aliases: true, type: true, feed: true, feeds: true, domains: true, fromAddresses: true, website: true, notes: true, hideFromOtherOrgs: true, parentId: true, linkedOrganizationId: true },
    });
    if (!p) return null;
    const [parent, children, brands, publications, lists, organization, emails] = await Promise.all([
      p.parentId ? tx.ispyPublisher.findFirst({ where: { id: p.parentId, deletedAt: null }, select: { id: true, name: true } }) : null,
      tx.ispyPublisher.findMany({ where: { parentId: p.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      tx.ispyBrand.findMany({ where: { publisherId: p.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, aliases: true, linkedBrandId: true, _count: { select: { publications: { where: { deletedAt: null } } } } } }),
      publicationList(tx, { publisherId: p.id }),
      tx.ispyList.count({ where: { publisherId: p.id, deletedAt: null } }),
      linkedOrganization(tx, p.linkedOrganizationId),
      recentEmails(tx, { publisherId: p.id }, opts.recent),
    ]);
    const gurus = await guruList(tx, publications.map((x) => x.id), { publisherId: p.id });
    const pcBrandIds = brands.map((b) => b.linkedBrandId).filter((x): x is string => Boolean(x));
    const pcBrands = pcBrandIds.length ? await tx.brand.findMany({ where: { id: { in: pcBrandIds } }, select: { id: true, name: true } }) : [];
    const pcById = new Map(pcBrands.map((b) => [b.id, b]));
    const { parentId: _parentId, linkedOrganizationId: _org, ...publisher } = p;
    return {
      publisher,
      parent,
      children,
      organization,
      brands: brands.map((b) => ({ id: b.id, name: b.name, aliases: b.aliases, linkedBrand: b.linkedBrandId ? (pcById.get(b.linkedBrandId) ?? null) : null, publications: b._count.publications })),
      publications,
      gurus,
      lists,
      emails,
    };
  });
  if (!data) return null;
  return { ...data, promos: await recentPromos({ publisherRefId: id }, opts.recent) };
}

export type BrandProfile = {
  brand: { id: string; name: string; aliases: string[] };
  publisher: Ref & { type: string; feed: string };
  linkedBrand: (Ref & { organization: OrgRef | null }) | null;
  organization: LinkedOrganization | null;
  publications: ProfilePublication[];
  gurus: ProfileGuru[];
  emails: { count: number; recent: RecentEmail[] };
  promos: { count: number; recent: ProfilePromo[] };
};

export async function loadBrandProfile(id: string, opts: ProfileOptions = {}): Promise<BrandProfile | null> {
  const data = await ispyDb(async (tx) => {
    const b = await tx.ispyBrand.findFirst({ where: { id, deletedAt: null, publisher: { deletedAt: null } }, select: { id: true, name: true, aliases: true, linkedBrandId: true, publisher: { select: { id: true, name: true, type: true, feed: true, linkedOrganizationId: true } } } });
    if (!b) return null;
    const publications = await publicationList(tx, { brandId: b.id });
    const pubIds = publications.map((p) => p.id);
    const pc = b.linkedBrandId ? await tx.brand.findUnique({ where: { id: b.linkedBrandId }, select: { id: true, name: true, organization: { select: { id: true, name: true, slug: true, deletedAt: true } } } }) : null;
    const pcOrg = pc?.organization && !pc.organization.deletedAt ? { id: pc.organization.id, name: pc.organization.name, slug: pc.organization.slug } : null;
    const [gurus, emails, organization] = await Promise.all([
      guruList(tx, pubIds),
      pubIds.length ? recentEmails(tx, { publicationId: { in: pubIds } }, opts.recent) : { count: 0, recent: [] },
      linkedOrganization(tx, pcOrg?.id ?? b.publisher.linkedOrganizationId),
    ]);
    const { linkedOrganizationId: _org, ...publisher } = b.publisher;
    return {
      brand: { id: b.id, name: b.name, aliases: b.aliases },
      publisher,
      linkedBrand: pc ? { id: pc.id, name: pc.name, organization: pcOrg } : null,
      organization,
      publications,
      gurus,
      emails,
      pubIds,
    };
  });
  if (!data) return null;
  const { pubIds, ...rest } = data;
  return { ...rest, promos: pubIds.length ? await recentPromos({ publicationRefId: { in: pubIds } }, opts.recent) : { count: 0, recent: [] } };
}

export type SetupOffer = { label: string; price: string; term: string };
export type SetupRecord = {
  id: string;
  name: string;
  code: string;
  dedicatedCode: string | null;
  slug: string | null;
  tagline: string | null;
  description: string | null;
  longDescription: string | null;
  positioning: string | null;
  audience: string | null;
  websiteUrl: string | null;
  signupUrl: string | null;
  retailPrice: string | null;
  lifetimePrice: string | null;
  otherRetailPrice: string | null;
  pricingNotes: string | null;
  orderFormUrl: string | null;
  priceStatus: string;
  frequency: string | null;
  status: string;
  deleted: boolean;
  offers: SetupOffer[];
  editors: { id: string; name: string; slug: string; role: string }[];
  organization: OrgRef | null;
  brand: Ref | null;
};

/** Offers as people typed them in Publication Setup ([{ label, price, term }]); anything else is dropped. */
export function parseOffers(value: unknown): SetupOffer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((o) => {
    if (!o || typeof o !== "object") return [];
    const r = o as Record<string, unknown>;
    const s = (k: string) => (typeof r[k] === "string" || typeof r[k] === "number" ? String(r[k]).trim() : "");
    const offer = { label: s("label"), price: s("price"), term: s("term") };
    return offer.label || offer.price ? [offer] : [];
  });
}

export type PublicationProfile = {
  publication: { id: string; name: string; aliases: string[]; code: string | null; funnel: string | null; notes: string | null };
  publisher: Ref & { type: string; feed: string };
  brand: Ref | null;
  organization: OrgRef | null;
  setup: SetupRecord | null;
  lists: { id: string; name: string; category: string; kind: string; editorialPubCode: string | null; dedicatedPubCode: string | null; isIgnored: boolean }[];
  gurus: ProfileGuru[];
  emails: { count: number; recent: RecentEmail[] };
  promos: { count: number; recent: ProfilePromo[] };
};

export async function loadPublicationProfile(id: string, opts: ProfileOptions = {}): Promise<PublicationProfile | null> {
  const data = await ispyDb(async (tx) => {
    const p = await tx.ispyPublication.findFirst({
      where: { id, deletedAt: null, publisher: { deletedAt: null } },
      select: {
        id: true, name: true, aliases: true, code: true, funnel: true, notes: true, linkedCalendarPublicationId: true, linkedOrganizationId: true,
        publisher: { select: { id: true, name: true, type: true, feed: true, linkedOrganizationId: true } },
        brand: { select: { id: true, name: true, deletedAt: true } },
      },
    });
    if (!p) return null;
    const [cal, lists, gurus, emails] = await Promise.all([
      p.linkedCalendarPublicationId
        ? tx.calendarPublication.findUnique({
            where: { id: p.linkedCalendarPublicationId },
            select: {
              id: true, name: true, code: true, dedicatedCode: true, slug: true, tagline: true, description: true, longDescription: true, positioning: true, audience: true, websiteUrl: true, signupUrl: true, retailPrice: true, lifetimePrice: true, otherRetailPrice: true, pricingNotes: true, orderFormUrl: true, priceStatus: true, frequency: true, status: true, offers: true, deletedAt: true, organizationId: true, brandId: true,
              editorLinks: { orderBy: { sortOrder: "asc" }, select: { role: true, editor: { select: { id: true, name: true, slug: true, deletedAt: true } } } },
            },
          })
        : null,
      tx.ispyList.findMany({ where: { publicationId: p.id, deletedAt: null }, orderBy: { name: "asc" }, take: 200, select: { id: true, name: true, category: true, kind: true, editorialPubCode: true, dedicatedPubCode: true, isIgnored: true } }),
      guruList(tx, [p.id]),
      recentEmails(tx, { publicationId: p.id }, opts.recent),
    ]);
    const orgId = cal?.organizationId ?? p.linkedOrganizationId ?? p.publisher.linkedOrganizationId;
    const [org, calBrand] = await Promise.all([
      orgId ? tx.organization.findFirst({ where: { id: orgId, deletedAt: null }, select: { id: true, name: true, slug: true } }) : null,
      cal ? tx.brand.findUnique({ where: { id: cal.brandId }, select: { id: true, name: true } }) : null,
    ]);
    const setup: SetupRecord | null = cal
      ? {
          id: cal.id,
          name: cal.name,
          code: cal.code,
          dedicatedCode: cal.dedicatedCode,
          slug: cal.slug,
          tagline: cal.tagline,
          description: cal.description,
          longDescription: cal.longDescription,
          positioning: cal.positioning,
          audience: cal.audience,
          websiteUrl: cal.websiteUrl,
          signupUrl: cal.signupUrl,
          retailPrice: cal.retailPrice,
          lifetimePrice: cal.lifetimePrice,
          otherRetailPrice: cal.otherRetailPrice,
          pricingNotes: cal.pricingNotes,
          orderFormUrl: cal.orderFormUrl,
          priceStatus: cal.priceStatus,
          frequency: cal.frequency,
          status: cal.status,
          deleted: Boolean(cal.deletedAt),
          offers: parseOffers(cal.offers),
          editors: cal.editorLinks.filter((l) => !l.editor.deletedAt).map((l) => ({ id: l.editor.id, name: l.editor.name, slug: l.editor.slug, role: l.role })),
          organization: cal.organizationId === org?.id ? org : null,
          brand: calBrand,
        }
      : null;
    const { publisher, brand, linkedCalendarPublicationId: _cal, linkedOrganizationId: _org, ...publication } = p;
    const { linkedOrganizationId: _porg, ...pub } = publisher;
    return { publication, publisher: pub, brand: brand && !brand.deletedAt ? { id: brand.id, name: brand.name } : null, organization: org, setup, lists, gurus, emails };
  });
  if (!data) return null;
  return { ...data, promos: await recentPromos({ publicationRefId: id }, opts.recent) };
}

export type GuruEditor = { id: string; name: string; slug: string; title: string | null; brandId: string; shortBio: string | null; longBio: string | null; specialties: string[]; organization: OrgRef };

export type GuruProfile = {
  guru: { id: string; name: string; aliases: string[]; feed: string; notes: string | null; isIgnored: boolean; isSecondaryVoice: boolean; publisherSource: string | null };
  /** Linked only as a contributor (support staff): no bio, no Brain note. */
  contributorOnly: boolean;
  publisher: (Ref & { type: string }) | null;
  otherPublishers: Ref[];
  publications: (Ref & { code: string | null; role: string; publisher: Ref })[];
  lists: (Ref & { isPrimary: boolean; isIgnored: boolean })[];
  /** Emails on the guru's lists (any date) plus emails naming the guru (GURU_NAME_DAYS days), newest first. */
  emails: { count: number; capped: boolean; recent: RecentEmail[] };
  promos: { count: number; recent: ProfilePromo[] };
  /** Publication Setup editors who are this guru (pubsetup_editors.ispy_guru_id). */
  editors: GuruEditor[];
};

/**
 * The guru-email rule (cheap and bounded): an email belongs to a guru when it arrived on one of the guru's lists
 * (ispy_guru_lists, not ignored), or when its gurus column names the guru (name or alias) and it arrived in the last
 * GURU_NAME_DAYS days in the guru's feed (that part uses the feed + date index). Counts stop at GURU_EMAIL_CAP.
 */
async function guruEmails(tx: IspyTx, guru: { name: string; aliases: string[]; feed: string }, listIds: string[], take = RECENT): Promise<GuruProfile["emails"]> {
  const names = guruNames(guru);
  const since = new Date(Date.now() - GURU_NAME_DAYS * 86_400_000);
  const cap = GURU_EMAIL_CAP + 1;
  const [rows, counted] = await Promise.all([
    tx.$queryRaw<{ id: string; subject: string; receivedAt: Date; emailType: string; fromName: string | null; listId: string | null; publicationId: string | null }[]>`
      SELECT id, subject, received_at AS "receivedAt", email_type AS "emailType", from_name AS "fromName", list_id AS "listId", publication_id AS "publicationId"
      FROM ispy_emails
      WHERE list_id = ANY(${listIds}::uuid[])
         OR (feed = ${guru.feed} AND received_at >= ${since} AND gurus && ${names}::text[])
      ORDER BY received_at DESC
      LIMIT ${take}`,
    tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ispy_emails
        WHERE list_id = ANY(${listIds}::uuid[])
           OR (feed = ${guru.feed} AND received_at >= ${since} AND gurus && ${names}::text[])
        LIMIT ${cap}
      ) x`,
  ]);
  const n = counted[0]?.n ?? 0;
  return { count: Math.min(n, GURU_EMAIL_CAP), capped: n > GURU_EMAIL_CAP, recent: await emailRefs(tx, rows) };
}

export async function loadGuruProfile(id: string, opts: ProfileOptions = {}): Promise<GuruProfile | null> {
  const data = await ispyDb(async (tx) => {
    const g = await tx.ispyGuru.findUnique({
      where: { id },
      select: {
        id: true, name: true, aliases: true, feed: true, notes: true, isIgnored: true, isSecondaryVoice: true, publisherId: true, publisherSource: true,
        publications: { select: { role: true, publication: { select: { id: true, name: true, code: true, deletedAt: true, publisher: { select: { id: true, name: true } } } } } },
        lists: { select: { isPrimary: true, isIgnored: true, list: { select: { id: true, name: true, deletedAt: true } } } },
      },
    });
    if (!g) return null;
    const publisherIds = g.publisherId ? [g.publisherId] : [];
    const publishers = publisherIds.length ? await tx.ispyPublisher.findMany({ where: { id: { in: publisherIds }, deletedAt: null }, select: { id: true, name: true, type: true } }) : [];
    const main = publishers.find((p) => p.id === g.publisherId) ?? null;
    const lists = g.lists.filter((l) => !l.list.deletedAt).map((l) => ({ id: l.list.id, name: l.list.name, isPrimary: l.isPrimary, isIgnored: l.isIgnored }));
    const emails = await guruEmails(tx, g, lists.filter((l) => !l.isIgnored).map((l) => l.id), opts.recent);
    const editorRows = await tx.pubEditor.findMany({
      where: { ispyGuruId: g.id, deletedAt: null },
      orderBy: { name: "asc" },
      take: 20,
      select: { id: true, name: true, slug: true, title: true, brandId: true, shortBio: true, longBio: true, specialties: true, organizationId: true },
    });
    const editorOrgs = editorRows.length ? await tx.organization.findMany({ where: { id: { in: editorRows.map((e) => e.organizationId) }, deletedAt: null }, select: { id: true, name: true, slug: true } }) : [];
    const editorOrg = new Map(editorOrgs.map((o) => [o.id, o]));
    const editors: GuruEditor[] = editorRows.flatMap(({ organizationId, ...e }) => {
      const organization = editorOrg.get(organizationId);
      return organization ? [{ ...e, organization }] : [];
    });
    const livePublications = g.publications.filter((p) => !p.publication.deletedAt);
    return {
      guru: { id: g.id, name: g.name, aliases: g.aliases, feed: g.feed, notes: g.notes, isIgnored: g.isIgnored, isSecondaryVoice: g.isSecondaryVoice, publisherSource: g.publisherSource },
      contributorOnly: isContributorOnly(livePublications.map((p) => p.role)),
      publisher: main,
      otherPublishers: publishers.filter((p) => p.id !== g.publisherId).map((p) => ({ id: p.id, name: p.name })),
      publications: editorsFirst(livePublications.map((p) => ({ id: p.publication.id, name: p.publication.name, code: p.publication.code, role: normalizeGuruRole(p.role), publisher: p.publication.publisher }))),
      lists: lists.sort((a, b) => a.name.localeCompare(b.name)),
      emails,
      editors,
    };
  });
  if (!data) return null;
  return { ...data, promos: await recentPromos({ guruLinks: { some: { guruId: id } } }, opts.recent) };
}
