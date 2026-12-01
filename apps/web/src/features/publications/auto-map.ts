import { appendPlatformAudit, Prisma } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { clearRegistryCache } from "../promo-model/registry-links";
import { syncRelatedNotes, type RecordType } from "./brain-notes";
import { clearRecordDirectoryCache } from "./records";
import curatedFile from "./curated-gurus.json";
import { guruIsOpen, planAutoMap, type CuratedGuru, type GuruReview, type MapPlan, type MapSnapshot, type PublicationReview } from "./auto-map-core";

/**
 * The publications.auto-map job, database side: load the registry, plan with auto-map-core.ts, apply only the
 * high-confidence changes (guru publishers, contributor → editor, missing pub codes), audit each one, and refresh a
 * bounded number of Brain notes. Every write is conditional (still empty, still contributor, still automatic), so a
 * person's change made meanwhile wins and a second run changes nothing. A dry run decides everything and writes
 * nothing. The rest is the "Needs mapping" review list (loadMappingReview).
 */

export const AUTO_MAP_JOB = "publications.auto-map";
/** At most this many records get their Brain note rewritten right away; the nightly publications.brain-sync does the rest. */
export const AUTO_MAP_NOTE_LIMIT = 40;

export const CURATED_GURUS: CuratedGuru[] = (curatedFile as { gurus: CuratedGuru[] }).gurus;

/** Limit a run to some publishers' publications and some gurus (tests). */
export type MapScope = { publisherIds: string[]; guruIds: string[] };

export async function loadMappingSnapshot(scope?: MapScope): Promise<MapSnapshot> {
  return ispyDb(async (tx) => {
    const [publishers, publications, gurus] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { deletedAt: null, ...(scope ? { id: { in: scope.publisherIds } } : {}) }, select: { id: true, name: true, feed: true } }),
      tx.ispyPublication.findMany({
        where: { deletedAt: null, publisher: { deletedAt: null }, ...(scope ? { publisherId: { in: scope.publisherIds } } : {}) },
        select: { id: true, name: true, aliases: true, publisherId: true, code: true, linkedCalendarPublicationId: true, lists: { where: { deletedAt: null }, select: { name: true, editorialPubCode: true } } },
      }),
      tx.ispyGuru.findMany({ where: scope ? { id: { in: scope.guruIds } } : {}, select: { id: true, name: true, aliases: true, feed: true, publisherId: true, publisherSource: true, isIgnored: true } }),
    ]);
    const pubIds = publications.map((p) => p.id);
    const guruIds = gurus.map((g) => g.id);
    const calIds = publications.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
    const [links, setupLinks, guruLists] = await Promise.all([
      tx.ispyGuruPublication.findMany({ where: { publicationId: { in: pubIds }, guruId: { in: guruIds } }, select: { guruId: true, publicationId: true, role: true, source: true } }),
      calIds.length
        ? tx.pubPublicationEditor.findMany({ where: { publicationId: { in: calIds }, editor: { ispyGuruId: { not: null }, deletedAt: null } }, select: { publicationId: true, role: true, editor: { select: { ispyGuruId: true } } } })
        : [],
      tx.ispyGuruList.findMany({ where: { guruId: { in: guruIds }, isIgnored: false, list: { deletedAt: null } }, select: { guruId: true, list: { select: { name: true } } } }),
    ]);
    const regOfCal = new Map(publications.filter((p) => p.linkedCalendarPublicationId).map((p) => [p.linkedCalendarPublicationId!, p.id]));
    const listsOf = new Map<string, string[]>();
    for (const l of guruLists) listsOf.set(l.guruId, [...(listsOf.get(l.guruId) ?? []), l.list.name]);
    return {
      publishers,
      gurus,
      links,
      guruLists: listsOf,
      publications: publications.map(({ lists, ...p }) => ({ ...p, listCodes: lists.map((l) => l.editorialPubCode ?? "").filter(Boolean), lists: lists.map((l) => l.name) })),
      setupEditors: setupLinks.flatMap((l) => {
        const publicationId = regOfCal.get(l.publicationId);
        return publicationId && l.editor.ispyGuruId ? [{ guruId: l.editor.ispyGuruId, publicationId, role: l.role }] : [];
      }),
    };
  });
}

export type AutoMapResult = {
  dryRun: boolean;
  rolesUpgraded: number;
  publishersSet: number;
  publishersFromLinks: number;
  publishersCurated: number;
  codesSet: number;
  skippedChanged: number;
  reviewGurus: number;
  reviewPublications: number;
  curatedOverridden: number;
  notesRefreshed: number;
};

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** Run the mapping. `dryRun` writes nothing (no changes, audits or notes) and reports what it would do. */
export async function runAutoMap(opts: { dryRun?: boolean; actorId?: string | null; scope?: MapScope; curated?: CuratedGuru[] } = {}): Promise<AutoMapResult & { plan: MapPlan }> {
  const dryRun = opts.dryRun === true;
  const plan = planAutoMap(await loadMappingSnapshot(opts.scope), opts.curated ?? CURATED_GURUS);
  const result: AutoMapResult = {
    dryRun,
    rolesUpgraded: 0,
    publishersSet: 0,
    publishersFromLinks: 0,
    publishersCurated: 0,
    codesSet: 0,
    skippedChanged: 0,
    reviewGurus: plan.reviewGurus.length,
    reviewPublications: plan.reviewPublications.length,
    curatedOverridden: plan.curatedOverridden,
    notesRefreshed: 0,
  };
  if (dryRun) {
    result.rolesUpgraded = plan.roles.length;
    result.publishersSet = plan.publishers.length;
    result.publishersCurated = plan.publishers.filter((p) => p.source === "curated").length;
    result.publishersFromLinks = result.publishersSet - result.publishersCurated;
    result.codesSet = plan.codes.length;
    return { ...result, plan };
  }
  const actorId = opts.actorId ?? null;
  const touched: { type: RecordType; id: string }[] = [];
  const touch = (type: RecordType, id: string) => {
    if (!touched.some((t) => t.type === type && t.id === id)) touched.push({ type, id });
  };

  for (const r of plan.roles) {
    const n = await ispyDb((tx) => tx.ispyGuruPublication.updateMany({ where: { guruId: r.guruId, publicationId: r.publicationId, role: "contributor", source: "auto" }, data: { role: "editor" } }));
    if (!n.count) {
      result.skippedChanged += 1;
      continue;
    }
    result.rolesUpgraded += 1;
    await appendPlatformAudit({ actorId, action: "ispy.guru.role_mapped", targetType: "ispy_guru", targetId: r.guruId, metadata: { publicationId: r.publicationId, from: "contributor", to: "editor", reason: r.reason, job: AUTO_MAP_JOB } });
    touch("guru", r.guruId);
    touch("publication", r.publicationId);
  }

  for (const p of plan.publishers) {
    const n = await ispyDb((tx) =>
      tx.ispyGuru.updateMany({ where: { id: p.guruId, publisherId: null, OR: [{ publisherSource: null }, { publisherSource: { not: "staff" } }] }, data: { publisherId: p.publisherId, publisherSource: p.source } }),
    );
    if (!n.count) {
      result.skippedChanged += 1;
      continue;
    }
    result.publishersSet += 1;
    if (p.source === "curated") result.publishersCurated += 1;
    else result.publishersFromLinks += 1;
    await appendPlatformAudit({
      actorId,
      action: "ispy.guru.publisher_mapped",
      targetType: "ispy_guru",
      targetId: p.guruId,
      metadata: { publisherId: p.publisherId, source: p.source, reason: p.reason, evidence: p.evidence.map((e) => ({ publisherId: e.publisherId, links: e.links, editorLinks: e.editorLinks })), job: AUTO_MAP_JOB },
    });
    touch("guru", p.guruId);
  }

  for (const c of plan.codes) {
    let count = 0;
    try {
      count = (await ispyDb((tx) => tx.ispyPublication.updateMany({ where: { id: c.publicationId, code: null, deletedAt: null }, data: { code: c.code } }))).count;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    if (!count) {
      result.skippedChanged += 1;
      continue;
    }
    result.codesSet += 1;
    await appendPlatformAudit({ actorId, action: "ispy.publication.code_mapped", targetType: "ispy_publication", targetId: c.publicationId, metadata: { code: c.code, reason: "single_list_code", job: AUTO_MAP_JOB } });
    touch("publication", c.publicationId);
  }

  const changed = result.rolesUpgraded + result.publishersSet + result.codesSet;
  if (changed) {
    clearRegistryCache();
    clearRecordDirectoryCache();
  }
  await appendPlatformAudit({ actorId, action: "publications.auto_map.run", targetType: "job", targetId: AUTO_MAP_JOB, metadata: { ...result, job: AUTO_MAP_JOB } as unknown as Prisma.InputJsonValue });
  // Bounded fan-out: the first records changed now, the rest tonight (publications.brain-sync).
  for (const t of touched.slice(0, AUTO_MAP_NOTE_LIMIT)) {
    await syncRelatedNotes(t.type, t.id).catch((error: unknown) => console.error("[publications] auto-map note failed", t.type, t.id, error));
    result.notesRefreshed += 1;
  }
  return { ...result, plan };
}

export type MappingReview = {
  gurus: GuruReview[];
  publications: PublicationReview[];
  /** Gurus whose publisher the job set and no person has confirmed yet. */
  toCheck: { guruId: string; source: string }[];
};

/** The "Needs mapping" list: what the job would leave unresolved now, plus publishers set by mapping to check. */
export async function loadMappingReview(): Promise<MappingReview> {
  const snap = await loadMappingSnapshot();
  const plan = planAutoMap(snap, CURATED_GURUS);
  // What the job would set on its next run is not "needs mapping": only what it cannot decide.
  return {
    gurus: plan.reviewGurus,
    publications: plan.reviewPublications,
    toCheck: snap.gurus.filter((g) => !guruIsOpen(g) && g.publisherId && (g.publisherSource === "auto" || g.publisherSource === "curated")).map((g) => ({ guruId: g.id, source: g.publisherSource! })),
  };
}
