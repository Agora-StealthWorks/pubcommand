/**
 * Promos ↔ the Publications registry (database side of registry-core.ts). A promo references its publisher
 * (promos.publisher_ref_id), publication (promos.publication_ref_id) and gurus (promo_gurus) by id and reads their
 * names from the registry. Its old text columns (publisher, product, gurus) are legacy input only: this file resolves
 * them to registry records (exact name, alias or pub code) and records what does not resolve in
 * registry_link_reviews (Publications → Unlinked promo fields). It never creates a registry record from promo text.
 *
 * Writes go through platformTx (app.bypass_rls): the registry and the review list are platform tables, and the job
 * runs across organizations.
 */
import { NOT_DRAFT_PROMO, appendOrgAudit, appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { brandIdRedirects } from "../publications/one-brand";
import {
  autoLinksFromPublication, buildRegistryIndex, guruPublisherIds, handoffLinks, normalizeName, publicationFromCreativeCode, publicationLabel, registryForOrg, resolveGurus, resolvePromoType, resolvePublication, resolvePublisher, retiredNamesOf,
  type BucketSource, type Candidate, type MergePointer, type RegistryBrand, type RegistryIndex, type RemovedRecord, type Resolution, type RetiredName,
} from "./registry-core";
import { readBreakdown } from "./review-parse";
import type { PromoBucket } from "./view-types";
import { loadPublicationTypes, readPublicationTypes } from "../publication-types/store";
import { isUngradedType, ungradedReason } from "../publication-types/core";

export * from "./registry-core";

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------------------------------------
// The registry index (cached briefly per server; every write here clears it).

let cache: { at: number; index: RegistryIndex } | null = null;
const CACHE_MS = 60_000;

export function clearRegistryCache(): void {
  cache = null;
}

/** Publishers, publications and gurus that are not removed (or ignored), with their relations. */
export async function readRegistryIndex(tx: Tx): Promise<RegistryIndex> {
  const [publishers, publications, gurus] = await Promise.all([
    tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true, type: true, domains: true, linkedOrganizationId: true, hideFromOtherOrgs: true } }),
    tx.ispyPublication.findMany({
      where: { deletedAt: null, publisher: { deletedAt: null } },
      select: { id: true, publisherId: true, name: true, aliases: true, code: true, funnel: true, brandId: true, gurus: { select: { guruId: true, role: true } } },
    }),
    tx.ispyGuru.findMany({ where: { isIgnored: false }, select: { id: true, name: true, aliases: true, publisherId: true, publications: { select: { publicationId: true, role: true } } } }),
  ]);
  const orgIds = [...new Set(publishers.map((p) => p.linkedOrganizationId).filter((x): x is string => Boolean(x)))];
  const orgs = orgIds.length ? await tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : [];
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const { brands, retired } = await readBrandsAndRetired(tx, new Set(publishers.map((p) => p.id)));
  return buildRegistryIndex({
    brands,
    retired,
    publishers: publishers.map((p) => ({ ...p, organizationName: p.linkedOrganizationId ? (orgName.get(p.linkedOrganizationId) ?? null) : null })),
    publications: publications.map((p) => ({
      id: p.id, publisherId: p.publisherId, name: p.name, aliases: p.aliases, code: p.code,
      funnel: p.funnel,
      brandId: p.brandId,
      // The publication's gurus are its editors; contributors (support staff) are left out of menus and matching.
      guruIds: p.gurus.filter((g) => g.role === "editor").map((g) => g.guruId),
      editorIds: p.gurus.filter((g) => g.role === "editor").map((g) => g.guruId),
    })),
    gurus: gurus.map((g) => ({ id: g.id, name: g.name, aliases: g.aliases, publisherId: g.publisherId, publicationIds: g.publications.filter((x) => x.role === "editor").map((x) => x.publicationId),
      contributorOnly: g.publications.length > 0 && !g.publications.some((x) => x.role === "editor") })),
  });
}

/** The platform audit actions that record a publisher or brand merged or folded into another (from → into). */
const MERGE_ACTIONS = ["ispy.publisher.merged", "ispy.publisher.made_brand", "ispy.brand.merged"] as const;

/**
 * Live brands of live publishers, and the old names of removed publishers and brands that were merged or folded into
 * another record (registry-core retiredNamesOf). The merge pointers come from the platform audit (the merged record is
 * the target, the keeper in metadata `into` / `intoId`).
 */
async function readBrandsAndRetired(tx: Tx, livePublisherIds: ReadonlySet<string>): Promise<{ brands: RegistryBrand[]; retired: RetiredName[] }> {
  const [allBrands, removedPublishers] = await Promise.all([
    tx.ispyBrand.findMany({ select: { id: true, name: true, aliases: true, publisherId: true, deletedAt: true } }),
    tx.ispyPublisher.findMany({ where: { deletedAt: { not: null } }, select: { id: true, name: true, aliases: true } }),
  ]);
  const brands = allBrands.filter((b) => !b.deletedAt && livePublisherIds.has(b.publisherId)).map((b) => ({ id: b.id, name: b.name, aliases: b.aliases, publisherId: b.publisherId }));
  const removed: RemovedRecord[] = [
    ...removedPublishers.map((p) => ({ kind: "publisher" as const, ...p })),
    ...allBrands.filter((b) => b.deletedAt).map((b) => ({ kind: "brand" as const, id: b.id, name: b.name, aliases: b.aliases, ownerPublisherId: b.publisherId })),
  ];
  if (!removed.length) return { brands, retired: [] };
  const audits = await tx.platformAuditLog.findMany({
    where: { action: { in: [...MERGE_ACTIONS] }, targetId: { in: removed.map((r) => r.id) } },
    orderBy: { createdAt: "asc" },
    select: { action: true, targetId: true, metadata: true },
  });
  const moved = await brandIdRedirects(tx);
  const pointers: MergePointer[] = audits.flatMap((a) => {
    const meta = (a.metadata ?? {}) as { into?: unknown; intoId?: unknown };
    const intoId = typeof meta.into === "string" ? meta.into : typeof meta.intoId === "string" ? meta.intoId : null;
    if (!a.targetId || !intoId) return [];
    // A brand kept by a merge may have taken its organization brand's id since (one brand record).
    const kind = a.action === "ispy.brand.merged" ? ("brand" as const) : ("publisher" as const);
    return [{ kind, fromId: a.targetId, intoId: kind === "brand" ? (moved.get(intoId) ?? intoId) : intoId }];
  });
  const retired = retiredNamesOf({ livePublisherIds, liveBrandPublisher: new Map(brands.map((b) => [b.id, b.publisherId])), removed, pointers });
  return { brands, retired };
}

const orgViews = new WeakMap<RegistryIndex, Map<string, RegistryIndex>>();

/** registryForOrg, memoized per index: what one organization's promos may see and link. */
export function orgRegistry(index: RegistryIndex, orgId: string | null): RegistryIndex {
  if (!orgId) return index;
  let views = orgViews.get(index);
  if (!views) orgViews.set(index, (views = new Map()));
  let view = views.get(orgId);
  if (!view) views.set(orgId, (view = registryForOrg(index, orgId)));
  return view;
}

export async function loadRegistryIndex(options: { fresh?: boolean } = {}): Promise<RegistryIndex> {
  if (!options.fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.index;
  const index = await platformTx((tx) => readRegistryIndex(tx));
  cache = { at: Date.now(), index };
  return index;
}

// ---------------------------------------------------------------------------------------------------------
// Promo type (front-end / back-end) from the links.

type TypeRow = { id: string; organizationId: string; bucket: string | null; bucketSource: string | null; promoType: string | null; publicationRefId: string | null };
const TYPE_SELECT = { id: true, organizationId: true, bucket: true, bucketSource: true, promoType: true, publicationRefId: true } as const;

/** The promo's type now (registry-core resolvePromoType with its publication's funnel). */
export async function resolvedTypeOf(promo: Pick<TypeRow, "bucket" | "bucketSource" | "promoType" | "publicationRefId">): Promise<{ bucket: PromoBucket | null; source: BucketSource | null }> {
  const funnel = promo.publicationRefId ? (await loadRegistryIndex()).publicationById.get(promo.publicationRefId)?.funnel ?? null : null;
  return resolvePromoType(promo, funnel, await loadPublicationTypes());
}

/** Why a promo linked to this publication is not graded ("Not graded yet: the Promo Model grades only Front-end and Back-end promos."), else null. */
export async function ungradedReasonOfPromo(publicationRefId: string | null | undefined): Promise<string | null> {
  if (!publicationRefId) return null;
  const key = (await loadRegistryIndex()).publicationById.get(publicationRefId)?.funnel ?? null;
  return ungradedReason(await loadPublicationTypes(), key);
}

/**
 * Re-resolve and store the type of these promos (stored promos.bucket is always the resolved value, bucket_source
 * says who decided). A changed bucket is audited on the promo's organization as promo.bucket_set. Returns how many
 * changed.
 */
export async function refreshPromoTypes(tx: Tx, promoIds: readonly string[], actorId: string | null = null): Promise<number> {
  if (!promoIds.length) return 0;
  // draft-promos: re-resolves the stored type of the promos given; a draft's type follows its publication too
  const rows: TypeRow[] = await tx.promo.findMany({ where: { id: { in: [...promoIds] } }, select: TYPE_SELECT });
  const pubIds = [...new Set(rows.map((r) => r.publicationRefId).filter((x): x is string => Boolean(x)))];
  const funnels = new Map((pubIds.length ? await tx.ispyPublication.findMany({ where: { id: { in: pubIds } }, select: { id: true, funnel: true } }) : []).map((p) => [p.id, p.funnel]));
  // Read in this transaction: a grading change in Console → Publication types re-resolves promos right after it.
  const types = await readPublicationTypes(tx);
  let changed = 0;
  const audits: { orgId: string; promoId: string; bucket: string | null; previous: string | null; source: string | null }[] = [];
  for (const r of rows) {
    const next = resolvePromoType(r, r.publicationRefId ? funnels.get(r.publicationRefId) : null, types);
    if (next.bucket === r.bucket && next.source === r.bucketSource) continue;
    await tx.promo.update({ where: { id: r.id }, data: { bucket: next.bucket, bucketSource: next.source } });
    changed++;
    if (next.bucket !== r.bucket) audits.push({ orgId: r.organizationId, promoId: r.id, bucket: next.bucket, previous: r.bucket, source: next.source });
  }
  for (const a of audits) {
    await appendOrgAudit(a.orgId, { actorId, action: "promo.bucket_set", targetType: "promo", targetId: a.promoId, metadata: { bucket: a.bucket, previous: a.previous, source: a.source } }).catch(() => undefined);
  }
  return changed;
}

/**
 * A person's front-end / back-end choice on a promo record (null clears it, so the type resolves again). Refused for a
 * promo whose publication's type is its own group or not graded (Pro): such a promo never gets a bucket. The type is
 * re-resolved after every write (read in this transaction, so a just-changed grading counts).
 */
export async function setStaffBucket(tx: Tx, promoId: string, bucket: PromoBucket | null, actorId: string | null): Promise<{ ok: true; bucket: PromoBucket | null } | { ok: false; error: string }> {
  // draft-promos: write path by id: a person's bucket choice on a promo the caller already found
  const promo = await tx.promo.findUnique({ where: { id: promoId }, select: { publicationRefId: true } });
  if (!promo) return { ok: false, error: "That promo no longer exists." };
  if (bucket && promo.publicationRefId) {
    const pub = await tx.ispyPublication.findUnique({ where: { id: promo.publicationRefId }, select: { funnel: true } });
    const types = await readPublicationTypes(tx);
    if (isUngradedType(types, pub?.funnel)) return { ok: false, error: ungradedReason(types, pub?.funnel) ?? "This promo's publication type is not graded." };
  }
  await tx.promo.update({ where: { id: promoId }, data: { bucket, bucketSource: bucket ? "staff" : null } });
  await refreshPromoTypes(tx, [promoId], actorId);
  // draft-promos: write path by id: reads back what was just stored
  const stored = await tx.promo.findUniqueOrThrow({ where: { id: promoId }, select: { bucket: true } });
  return { ok: true, bucket: (stored.bucket as PromoBucket | null) ?? null };
}

// ---------------------------------------------------------------------------------------------------------
// The review list.

type EntityType = "publisher" | "publication" | "guru";

/** Open (or refresh) a review row for text that did not resolve. A dismissed or linked row is left alone. */
async function openReview(tx: Tx, input: { entityType: EntityType; promoId: string; orgId: string; rawText: string; candidates: Candidate[] }): Promise<boolean> {
  const rawText = input.rawText.trim().slice(0, 300);
  if (!rawText) return false;
  const existing = await tx.registryLinkReview.findUnique({ where: { promoId_entityType_rawText: { promoId: input.promoId, entityType: input.entityType, rawText } }, select: { id: true, status: true } });
  const candidates = input.candidates as unknown as Prisma.InputJsonValue;
  if (existing) {
    if (existing.status === "open") await tx.registryLinkReview.update({ where: { id: existing.id }, data: { candidates } });
    return false;
  }
  await tx.registryLinkReview.create({ data: { entityType: input.entityType, promoId: input.promoId, orgId: input.orgId, rawText, candidates } });
  return true;
}

/** Close the promo's open reviews of these kinds: the link is set now. */
async function closeReviews(tx: Tx, promoId: string, entityTypes: EntityType[], reviewedById: string | null = null): Promise<void> {
  if (!entityTypes.length) return;
  await tx.registryLinkReview.updateMany({ where: { promoId, entityType: { in: entityTypes }, status: "open" }, data: { status: "linked", reviewedById, reviewedAt: new Date() } });
}

// ---------------------------------------------------------------------------------------------------------
// Linking one promo from its text (the job and after a review).

type LinkRow = {
  id: string;
  organizationId: string;
  publisher: string | null;
  product: string | null;
  gurus: string[];
  promoCode: string | null;
  breakdown: Prisma.JsonValue;
  publisherRefId: string | null;
  publicationRefId: string | null;
  registryLinkSource: string | null;
  guruLinks: { guruId: string; source: string; role: string }[];
  codes: { codeKey: string }[];
};

const LINK_SELECT = {
  id: true, organizationId: true, publisher: true, product: true, gurus: true, promoCode: true, breakdown: true,
  publisherRefId: true, publicationRefId: true, registryLinkSource: true,
  guruLinks: { select: { guruId: true, source: true, role: true } },
  codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, take: 1, select: { codeKey: true } },
} as const;

export type LinkCounts = { promos: number; publishersLinked: number; publicationsLinked: number; gurusLinked: number; reviewsOpened: number; typesChanged: number; skippedStaff: number };
export const emptyLinkCounts = (): LinkCounts => ({ promos: 0, publishersLinked: 0, publicationsLinked: 0, gurusLinked: 0, reviewsOpened: 0, typesChanged: 0, skippedStaff: 0 });

/**
 * Extra text a finished review gives (the code-matched publisher and product, the OFFER publisher, the product and the
 * INTEL expert). Several publisher or product texts are tried in order. Hints are never stored as promo text.
 */
export type ReviewHints = { publisher?: string | null | readonly (string | null)[]; product?: string | null | readonly (string | null)[]; experts?: string[] };
const hintList = (value: string | null | undefined | readonly (string | null)[]): (string | null)[] => (value == null ? [] : typeof value === "string" ? [value] : [...value]);


/**
 * Fill the promo's empty links from its text, never overwriting a link (except automatic guru links an expert the
 * text names replaces) and never touching a promo whose links a
 * person set (registry_link_source = staff). Unmatched or ambiguous text opens a review row.
 */
export async function linkPromoFromText(tx: Tx, fullIndex: RegistryIndex, promo: LinkRow, hints: ReviewHints = {}, options: { refreshTypes?: boolean } = {}): Promise<LinkCounts> {
  const counts = emptyLinkCounts();
  counts.promos = 1;
  const refreshTypes = options.refreshTypes ?? true;
  if (promo.registryLinkSource === "staff") {
    counts.skippedStaff = 1;
    if (refreshTypes) counts.typesChanged += await refreshPromoTypes(tx, [promo.id]);
    return counts;
  }
  // Only records this promo's organization may see (another organization's hidden publisher never links).
  const index = orgRegistry(fullIndex, promo.organizationId);
  const breakdown = readBreakdown(promo.breakdown);
  let publisherId = promo.publisherRefId && index.publisherById.has(promo.publisherRefId) ? promo.publisherRefId : null;
  let publicationId = promo.publicationRefId && index.publicationById.has(promo.publicationRefId) ? promo.publicationRefId : null;
  const reviews: { entityType: EntityType; rawText: string; candidates: Candidate[] }[] = [];

  // Publisher text: the promo's own field, then the review's OFFER publisher.
  let publisherMiss: { text: string; r: Resolution } | null = null;
  if (!publisherId) {
    for (const text of [promo.publisher, ...hintList(hints.publisher)]) {
      const r = resolvePublisher(index, text, { orgId: promo.organizationId });
      if (r.id) {
        publisherId = r.id;
        break;
      }
      if (r.status !== "empty" && !publisherMiss) publisherMiss = { text: text!, r };
    }
  }

  // Publication: the promo's product, the review's product, then the creative code's pub code (the longest registry
  // code it starts with, only under the known publisher or else the organization's own publishers).
  let publicationMiss: { text: string; r: Resolution } | null = null;
  if (!publicationId) {
    for (const text of [promo.product, ...hintList(hints.product), breakdown?.product]) {
      const r = resolvePublication(index, text, publisherId);
      if (r.id) {
        publicationId = r.id;
        break;
      }
      if (r.status !== "empty" && !publicationMiss) publicationMiss = { text: text!, r };
    }
    if (!publicationId) {
      const owners = publisherId ? [publisherId] : index.publishers.filter((p) => p.linkedOrganizationId === promo.organizationId).map((p) => p.id);
      publicationId = publicationFromCreativeCode(index, promo.codes[0]?.codeKey, owners);
    }
  }
  const fromPublication = publicationId ? autoLinksFromPublication(index, publicationId) : null;
  if (!publisherId && fromPublication?.publisherId) publisherId = fromPublication.publisherId;
  if (!publisherId && publisherMiss) reviews.push({ entityType: "publisher", rawText: publisherMiss.text, candidates: publisherMiss.r.candidates });
  if (!publicationId && publicationMiss) reviews.push({ entityType: "publication", rawText: publicationMiss.text, candidates: publicationMiss.r.candidates });

  // Gurus: when the promo has none linked yet, from its text (unmatched names open reviews). When it has some, an
  // expert the text names that matches a registry guru replaces the automatic guru links (e.g. a hand-off promo's
  // publication editor); links a person set (promo_gurus.source staff) are never touched.
  const guruIds: string[] = [];
  const names = [...promo.gurus, ...(hints.experts ?? []), breakdown?.expert ?? ""].filter((n) => normalizeName(n));
  if (!promo.guruLinks.length) {
    for (const { name, resolution } of resolveGurus(index, names, { publisherId, publicationId })) {
      if (resolution.id) {
        if (!guruIds.includes(resolution.id)) guruIds.push(resolution.id);
      } else reviews.push({ entityType: "guru", rawText: name, candidates: resolution.candidates });
    }
    if (!guruIds.length && fromPublication?.guruIds.length) guruIds.push(...fromPublication.guruIds);
  } else {
    const auto = promo.guruLinks.filter((l) => l.source === "auto" && l.role === "guru").map((l) => l.guruId);
    const staff = new Set(promo.guruLinks.filter((l) => l.source !== "auto").map((l) => l.guruId));
    const matched: string[] = [];
    for (const { resolution } of resolveGurus(index, names, { publisherId, publicationId })) {
      if (resolution.id && !matched.includes(resolution.id)) matched.push(resolution.id);
    }
    const replace = auto.filter((id) => !matched.includes(id));
    const added = matched.filter((id) => !auto.includes(id) && !staff.has(id));
    if (auto.length && matched.length && (replace.length || added.length)) {
      await tx.promoGuru.deleteMany({ where: { promoId: promo.id, guruId: { in: replace }, source: "auto" } });
      guruIds.push(...matched.filter((id) => !staff.has(id)));
    }
  }

  const data: Prisma.PromoUncheckedUpdateInput = {};
  if (publisherId && publisherId !== promo.publisherRefId) {
    data.publisherRefId = publisherId;
    counts.publishersLinked++;
  }
  if (publicationId && publicationId !== promo.publicationRefId) {
    data.publicationRefId = publicationId;
    counts.publicationsLinked++;
  }
  if (Object.keys(data).length || guruIds.length) data.registryLinkSource = "auto";
  if (Object.keys(data).length) await tx.promo.update({ where: { id: promo.id }, data });
  for (const guruId of guruIds) {
    const made = await tx.promoGuru.createMany({ data: [{ organizationId: promo.organizationId, promoId: promo.id, guruId, source: "auto" }], skipDuplicates: true });
    counts.gurusLinked += made.count;
  }
  const linked: EntityType[] = [];
  if (publisherId) linked.push("publisher");
  if (publicationId) linked.push("publication");
  await closeReviews(tx, promo.id, linked);
  if (guruIds.length) {
    // Close the guru reviews whose text now names a linked guru.
    const open = await tx.registryLinkReview.findMany({ where: { promoId: promo.id, entityType: "guru", status: "open" }, select: { id: true, rawText: true } });
    const names = new Set(guruIds.flatMap((id) => { const g = index.guruById.get(id); return g ? [g.name, ...g.aliases].map(normalizeName) : []; }));
    const done = open.filter((o) => names.has(normalizeName(o.rawText))).map((o) => o.id);
    if (done.length) await tx.registryLinkReview.updateMany({ where: { id: { in: done } }, data: { status: "linked", reviewedAt: new Date() } });
  }
  for (const r of reviews) if (await openReview(tx, { ...r, promoId: promo.id, orgId: promo.organizationId })) counts.reviewsOpened++;
  if (refreshTypes) counts.typesChanged += await refreshPromoTypes(tx, [promo.id]);
  return counts;
}

const addCounts = (a: LinkCounts, b: LinkCounts) => {
  for (const k of Object.keys(a) as (keyof LinkCounts)[]) a[k] += b[k];
};

/** True when linking set a publisher, publication or guru link (the promo's Brain notes should be re-taught). */
export function linksChanged(counts: LinkCounts): boolean {
  return counts.publishersLinked + counts.publicationsLinked + counts.gurusLinked > 0;
}

/**
 * Re-teach these promos' Brain notes from their stored analysis (features/promos/reteach.ts, no AI) after their links
 * changed. Loaded lazily (reteach.ts reads this file). Never throws.
 */
export function reteachLinkedPromos(promoIds: readonly (string | null | undefined)[], actorId: string | null = null): void {
  if (!promoIds.some(Boolean)) return;
  const run = () =>
    import("../promos/reteach")
      .then((m) => m.reteachPromoNotes({ promoIds: promoIds.filter((id): id is string => Boolean(id)) }, { actorId }))
      .then(() => undefined)
      .catch((error: unknown) => console.error("[promo-model] Brain note re-teach after a link change failed", error));
  // `after` is registered synchronously, while the request is still open (registered later it may never run).
  try {
    after(run);
  } catch {
    // Outside a request (a job): run in the background now.
    void run();
  }
}

/**
 * Link one promo now (after its review finishes), with the review's text as extra hints. When links changed, the
 * promo's Brain notes are re-taught (no AI) unless `reteach: false` (the analyzer teaches them itself right after).
 */
export async function linkPromoRegistry(promoId: string, hints: ReviewHints = {}, options: { reteach?: boolean } = {}): Promise<LinkCounts> {
  const index = await loadRegistryIndex();
  const counts = await platformTx(async (tx) => {
    const promo = await tx.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, deletedAt: null, mergedIntoId: null }, select: LINK_SELECT });
    return promo ? linkPromoFromText(tx, index, promo, hints) : emptyLinkCounts();
  });
  if (options.reteach !== false && linksChanged(counts)) reteachLinkedPromos([promoId]);
  return counts;
}

const BATCH = 200;

/**
 * Job promo-model.link-registry: every live, unmerged promo of every organization gets its empty links filled; the
 * rest open review rows. Idempotent (a second run links and opens nothing new). Audited with the counts.
 */
export async function runLinkRegistry(input: { actorId?: string | null; promoIds?: string[] } = {}): Promise<LinkCounts> {
  const index = await loadRegistryIndex({ fresh: true });
  const counts = emptyLinkCounts();
  const relinked: string[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: LinkRow[] = await platformTx((tx) =>
      tx.promo.findMany({
        where: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, id: { ...(cursor ? { gt: cursor } : {}), ...(input.promoIds ? { in: input.promoIds } : {}) } },
        orderBy: { id: "asc" },
        take: BATCH,
        select: LINK_SELECT,
      }),
    );
    if (!page.length) break;
    await platformTx(async (tx) => {
      // Promos a person linked, or with publisher, publication and gurus all linked, have nothing to fill: only their
      // type is re-checked (once for the page, in case a publication's funnel changed).
      for (const promo of page) {
        const done = promo.registryLinkSource === "staff" || (promo.publisherRefId && promo.publicationRefId && promo.guruLinks.length);
        if (done) {
          counts.promos++;
          if (promo.registryLinkSource === "staff") counts.skippedStaff++;
        } else {
          const one = await linkPromoFromText(tx, index, promo, {}, { refreshTypes: false });
          if (linksChanged(one)) relinked.push(promo.id);
          addCounts(counts, one);
        }
      }
      counts.typesChanged += await refreshPromoTypes(tx, page.map((p) => p.id));
    });
    cursor = page[page.length - 1]!.id;
    if (page.length < BATCH) break;
  }
  await appendPlatformAudit({ actorId: input.actorId ?? null, action: "promo_model.registry_linked", targetType: "job", targetId: "promo-model.link-registry", metadata: counts });
  // The promos that got new links have their Brain notes re-taught from their stored analysis (no AI). Never fails the job.
  if (relinked.length) {
    await import("../promos/reteach")
      .then((m) => m.reteachPromoNotes({ promoIds: relinked }, { actorId: input.actorId ?? null }))
      .catch((error: unknown) => console.error("[promo-model] re-teach after linking failed", error));
  }
  return counts;
}

// ---------------------------------------------------------------------------------------------------------
// Re-checking the review list (Publications → Unlinked promo fields) against the registry as it is now.

export type RecheckCounts = {
  /** Open review rows checked. */
  reviews: number;
  /** Rows whose text now names one record and that were (or in a dry run would be) closed as linked. */
  resolved: number;
  /** Promos that got (or would get) a new link. */
  promosLinked: number;
  publishersLinked: number;
  publicationsLinked: number;
  gurusLinked: number;
  /** Rows of promos whose links a person set: left open for staff. */
  skippedStaff: number;
  /** Rows whose text now resolves to another record than the promo already links: left open for staff. */
  conflicts: number;
};
export type RecheckResult = RecheckCounts & { dryRun: boolean; examples: { entityType: string; text: string; record: string }[] };

type RecheckReview = { id: string; entityType: string; rawText: string };
type RecheckPromo = {
  id: string;
  organizationId: string;
  publisherRefId: string | null;
  publicationRefId: string | null;
  registryLinkSource: string | null;
  guruIds: string[];
};
/** What re-checking one promo's open review rows would do (pure: planReviewRecheck). */
export type RecheckPlan = {
  promoId: string;
  publisherId: string | null;
  publicationId: string | null;
  addGuruIds: string[];
  /** Review rows closed as linked. */
  closeIds: string[];
  /** Kinds whose link is newly set: every open row of that kind on the promo closes (as the link job does). */
  linkedKinds: EntityType[];
  examples: { entityType: string; text: string; record: string }[];
  skippedStaff: number;
  conflicts: number;
};

const KIND_ORDER: Record<string, number> = { publisher: 0, publication: 1, guru: 2 };

/**
 * Re-resolve one promo's open review rows with the registry as the promo's organization sees it now (a brand name, an
 * old name of a merged publisher, a record added since). Only empty links are filled; a promo whose links a person set
 * (registry_link_source staff) is left alone, and text that now names another record than the one already linked stays
 * open for staff. Publisher rows go first, so a publication or guru resolves under the publisher just found.
 */
export function planReviewRecheck(fullIndex: RegistryIndex, promo: RecheckPromo, reviews: readonly RecheckReview[]): RecheckPlan {
  const plan: RecheckPlan = { promoId: promo.id, publisherId: null, publicationId: null, addGuruIds: [], closeIds: [], linkedKinds: [], examples: [], skippedStaff: 0, conflicts: 0 };
  if (promo.registryLinkSource === "staff") {
    plan.skippedStaff = reviews.length;
    return plan;
  }
  const index = orgRegistry(fullIndex, promo.organizationId);
  let publisherId = promo.publisherRefId && index.publisherById.has(promo.publisherRefId) ? promo.publisherRefId : null;
  let publicationId = promo.publicationRefId && index.publicationById.has(promo.publicationRefId) ? promo.publicationRefId : null;
  const gurus = new Set(promo.guruIds);
  const addGuru = (id: string) => {
    if (gurus.has(id)) return;
    gurus.add(id);
    plan.addGuruIds.push(id);
  };
  const close =(r: RecheckReview, record: string) => {
    plan.closeIds.push(r.id);
    plan.examples.push({ entityType: r.entityType, text: r.rawText, record });
  };
  for (const r of [...reviews].sort((a, b) => (KIND_ORDER[a.entityType] ?? 9) - (KIND_ORDER[b.entityType] ?? 9))) {
    if (r.entityType === "publisher") {
      const hit = resolvePublisher(index, r.rawText, { orgId: promo.organizationId }).id;
      if (!hit) continue;
      if (publisherId && publisherId !== hit) {
        plan.conflicts++;
        continue;
      }
      if (!publisherId) plan.publisherId = publisherId = hit;
      close(r, index.publisherById.get(hit)?.name ?? hit);
    } else if (r.entityType === "publication") {
      const hit = resolvePublication(index, r.rawText, publisherId).id;
      if (!hit) continue;
      if (publicationId && publicationId !== hit) {
        plan.conflicts++;
        continue;
      }
      if (!publicationId) {
        plan.publicationId = publicationId = hit;
        const auto = autoLinksFromPublication(index, hit);
        if (!publisherId && auto.publisherId) plan.publisherId = publisherId = auto.publisherId;
        if (!gurus.size) for (const id of auto.guruIds) addGuru(id);
      }
      const pub = index.publicationById.get(hit);
      close(r, pub ? publicationLabel(pub) : hit);
    } else if (r.entityType === "guru") {
      const hit = resolveGurus(index, [r.rawText], { publisherId, publicationId })[0]?.resolution.id;
      if (!hit) continue;
      addGuru(hit);
      close(r, index.guruById.get(hit)?.name ?? hit);
    }
  }
  if (plan.publisherId) plan.linkedKinds.push("publisher");
  if (plan.publicationId) plan.linkedKinds.push("publication");
  return plan;
}

/**
 * Re-check the open rows of Publications → Unlinked promo fields against the registry as it is now (planReviewRecheck):
 * text that now names one record (a brand name, an old name of a merged or folded publisher, a record added since)
 * links the promo where that link is empty and closes the row. `texts`: only rows whose text is one of these names
 * (normalized), after a record was added or renamed. Each promo that changed is audited on its organization
 * (promo.registry_linked) and its Brain notes are re-taught; a run that closed rows is audited on the platform.
 * Dry run: the counts and examples, nothing written.
 */
export async function recheckOpenReviews(input: { dryRun?: boolean; texts?: readonly string[]; actorId?: string | null; via?: string } = {}): Promise<RecheckResult> {
  const dryRun = input.dryRun === true;
  const result: RecheckResult = { dryRun, reviews: 0, resolved: 0, promosLinked: 0, publishersLinked: 0, publicationsLinked: 0, gurusLinked: 0, skippedStaff: 0, conflicts: 0, examples: [] };
  const wanted = input.texts ? new Set(input.texts.map(normalizeName).filter(Boolean)) : null;
  if (wanted && !wanted.size) return result;
  const index = await loadRegistryIndex({ fresh: true });
  const rows = await platformTx((tx) =>
    tx.registryLinkReview.findMany({
      where: { status: "open", promo: { deletedAt: null, mergedIntoId: null } },
      orderBy: { id: "asc" },
      select: {
        id: true, entityType: true, rawText: true, promoId: true,
        promo: { select: { organizationId: true, publisherRefId: true, publicationRefId: true, registryLinkSource: true, guruLinks: { select: { guruId: true } } } },
      },
    }),
  );
  const byPromo = new Map<string, typeof rows>();
  for (const r of rows) {
    if (wanted && !wanted.has(normalizeName(r.rawText))) continue;
    result.reviews++;
    byPromo.set(r.promoId, [...(byPromo.get(r.promoId) ?? []), r]);
  }
  const relinked: string[] = [];
  for (const [promoId, reviews] of byPromo) {
    const p = reviews[0]!.promo;
    const promo: RecheckPromo = { id: promoId, organizationId: p.organizationId, publisherRefId: p.publisherRefId, publicationRefId: p.publicationRefId, registryLinkSource: p.registryLinkSource, guruIds: p.guruLinks.map((g) => g.guruId) };
    const plan = planReviewRecheck(index, promo, reviews);
    result.skippedStaff += plan.skippedStaff;
    result.conflicts += plan.conflicts;
    if (!plan.closeIds.length) continue;
    if (dryRun) {
      addPlan(result, plan);
      continue;
    }
    const applied = await platformTx(async (tx) => {
      // The promo as it is now: a link set meanwhile (by a person or the job) wins; the plan is dropped.
      // draft-promos: write path by id: the promo as it is now, inside a planned relink
      const now = await tx.promo.findFirst({ where: { id: promoId, deletedAt: null }, select: { publisherRefId: true, publicationRefId: true, registryLinkSource: true } });
      if (!now || now.registryLinkSource === "staff" || now.publisherRefId !== promo.publisherRefId || now.publicationRefId !== promo.publicationRefId) return false;
      // A row staff dismissed or linked meanwhile: the plan is stale, drop it.
      if ((await tx.registryLinkReview.count({ where: { id: { in: plan.closeIds }, status: "open" } })) !== plan.closeIds.length) return false;
      const data: Prisma.PromoUncheckedUpdateInput = {};
      if (plan.publisherId) data.publisherRefId = plan.publisherId;
      if (plan.publicationId) data.publicationRefId = plan.publicationId;
      if (Object.keys(data).length || plan.addGuruIds.length) await tx.promo.update({ where: { id: promoId }, data: { ...data, registryLinkSource: "auto" } });
      if (plan.addGuruIds.length) await tx.promoGuru.createMany({ data: plan.addGuruIds.map((guruId) => ({ organizationId: promo.organizationId, promoId, guruId, source: "auto" })), skipDuplicates: true });
      await tx.registryLinkReview.updateMany({ where: { id: { in: plan.closeIds }, status: "open" }, data: { status: "linked", reviewedById: input.actorId ?? null, reviewedAt: new Date() } });
      await closeReviews(tx, promoId, plan.linkedKinds, input.actorId ?? null);
      await refreshPromoTypes(tx, [promoId], input.actorId ?? null);
      return true;
    });
    if (!applied) continue;
    addPlan(result, plan);
    const changed = Boolean(plan.publisherId || plan.publicationId || plan.addGuruIds.length);
    if (changed) relinked.push(promoId);
    await appendOrgAudit(promo.organizationId, {
      actorId: input.actorId ?? null, action: "promo.registry_linked", targetType: "promo", targetId: promoId,
      metadata: { from: "recheck", via: input.via ?? "job", reviewsClosed: plan.closeIds.length, publisherId: plan.publisherId, publicationId: plan.publicationId, guruIds: plan.addGuruIds },
    }).catch((error: unknown) => console.error("[promo-model] re-check audit failed", promoId, error));
  }
  if (!dryRun && result.resolved) {
    clearRegistryCache();
    const counts: RecheckCounts = {
      reviews: result.reviews, resolved: result.resolved, promosLinked: result.promosLinked, publishersLinked: result.publishersLinked,
      publicationsLinked: result.publicationsLinked, gurusLinked: result.gurusLinked, skippedStaff: result.skippedStaff, conflicts: result.conflicts,
    };
    await appendPlatformAudit({ actorId: input.actorId ?? null, action: "promo_model.reviews_rechecked", targetType: "job", targetId: RECHECK_JOB, metadata: { ...counts, via: input.via ?? "job", ...(wanted ? { texts: wanted.size } : {}) } }).catch(
      (error: unknown) => console.error("[promo-model] re-check audit failed", error),
    );
  }
  if (relinked.length) {
    await import("../promos/reteach")
      .then((m) => m.reteachPromoNotes({ promoIds: relinked }, { actorId: input.actorId ?? null }))
      .catch((error: unknown) => console.error("[promo-model] re-teach after re-check failed", error));
  }
  return result;
}

/** The manual job that runs recheckOpenReviews (dry run supported); the nightly link job runs it at its end too. */
export const RECHECK_JOB = "promo-model.reresolve-reviews";

function addPlan(result: RecheckResult, plan: RecheckPlan) {
  result.resolved += plan.closeIds.length;
  if (plan.publisherId || plan.publicationId || plan.addGuruIds.length) result.promosLinked++;
  if (plan.publisherId) result.publishersLinked++;
  if (plan.publicationId) result.publicationsLinked++;
  result.gurusLinked += plan.addGuruIds.length;
  for (const e of plan.examples) if (result.examples.length < 25) result.examples.push(e);
}

/**
 * After a publisher or brand was added, renamed or given aliases: re-check the open review rows whose text is one of
 * its names (recheckOpenReviews with `texts`). Runs after the response (or in the background outside a request) and
 * never fails the save.
 */
export function recheckReviewsNamed(names: readonly (string | null | undefined)[], actorId: string | null, via: string): void {
  const texts = names.filter((n): n is string => Boolean(n && normalizeName(n)));
  if (!texts.length) return;
  const run = () =>
    recheckOpenReviews({ texts, actorId, via })
      .then(() => undefined)
      .catch((error: unknown) => console.error("[promo-model] re-check of unlinked promo fields failed", error));
  try {
    after(run);
  } catch {
    void run();
  }
}

// ---------------------------------------------------------------------------------------------------------
// Promos made by a system hand-off (Intel email / video, iSpy Send to Analyzer).

/**
 * The live registry publication linked to a Publication Setup record (ispy_publications.linked_calendar_publication_id),
 * when there is exactly one; else null.
 */
export async function registryPublicationForSetup(calendarPublicationId: string | null | undefined): Promise<string | null> {
  if (!calendarPublicationId) return null;
  const rows = await platformTx((tx) =>
    tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null, publisher: { deletedAt: null } }, select: { id: true }, take: 2 }),
  );
  return rows.length === 1 ? rows[0]!.id : null;
}

export type HandoffGuruReview = { name: string; candidates: Candidate[] };

/**
 * The registry links a hand-off promo is created with (registry-core handoffLinks over what the organization may see):
 * `data` is the promo create data (publisher_ref_id, publication_ref_id, registry_link_source "auto" and its
 * promo_gurus); `guruReviews` are the named experts that matched no registry guru, for openHandoffGuruReviews once the
 * promo exists. The legacy text columns are never written. The review's text fills what is still empty later
 * (afterReview).
 */
export async function handoffPromoLinkData(
  organizationId: string,
  input: { publisherId?: string | null; publicationId?: string | null; calendarPublicationId?: string | null; experts?: readonly string[] },
): Promise<{
  data: { publisherRefId: string | null; publicationRefId: string | null; registryLinkSource: "auto" | null; guruLinks?: { create: { organizationId: string; guruId: string; source: string }[] } };
  guruReviews: HandoffGuruReview[];
}> {
  const publicationId = input.publicationId ?? (await registryPublicationForSetup(input.calendarPublicationId));
  const index = orgRegistry(await loadRegistryIndex(), organizationId);
  const links = handoffLinks(index, { publisherId: input.publisherId, publicationId, experts: input.experts });
  const any = Boolean(links.publisherId || links.publicationId || links.guruIds.length);
  return {
    data: {
      publisherRefId: links.publisherId,
      publicationRefId: links.publicationId,
      registryLinkSource: any ? "auto" : null,
      ...(links.guruIds.length ? { guruLinks: { create: links.guruIds.map((guruId) => ({ organizationId, guruId, source: "auto" })) } } : {}),
    },
    guruReviews: links.unmatchedExperts,
  };
}

/**
 * Open a guru review row (Publications → Unlinked promo fields) for each hand-off expert that matched no registry
 * guru, right after the promo is created (the same rows linkPromoFromText opens). Never creates a registry record.
 * Soft-fails; returns the number opened.
 */
export async function openHandoffGuruReviews(organizationId: string, promoId: string, reviews: readonly HandoffGuruReview[]): Promise<number> {
  if (!reviews.length) return 0;
  try {
    return await platformTx(async (tx) => {
      let opened = 0;
      for (const r of reviews) if (await openReview(tx, { entityType: "guru", promoId, orgId: organizationId, rawText: r.name, candidates: r.candidates })) opened++;
      return opened;
    });
  } catch (error) {
    console.error("[promo-model] could not open hand-off guru reviews", error);
    return 0;
  }
}

/**
 * A person changed the source's publisher (Intel: Set publisher on a captured email or video): its Promo Analyzer
 * promo follows, by id. The promo's gurus stay; its links are marked as set by staff. Returns what was stored.
 */
export async function relinkHandoffPromo(promoId: string, input: { publisherId: string | null; calendarPublicationId: string | null }, actorId: string | null): Promise<ManualLinks | null> {
  const publicationId = await registryPublicationForSetup(input.calendarPublicationId);
  const index = await loadRegistryIndex({ fresh: true });
  const stored = await platformTx(async (tx) => {
    // draft-promos: write path by id: hand-off relink of the promo the caller already found
    const promo = await tx.promo.findFirst({ where: { id: promoId, deletedAt: null }, select: { organizationId: true, guruLinks: { select: { guruId: true } } } });
    if (!promo) return null;
    // Only gurus of the new publisher stay (a capture moved to another publisher must not keep the old one's gurus);
    // with none left, the publication's own guru comes in (handoffLinks).
    const view = orgRegistry(index, promo.organizationId);
    const kept = input.publisherId
      ? promo.guruLinks.map((g) => g.guruId).filter((id) => {
          const guru = view.guruById.get(id);
          return guru ? guruPublisherIds(view, guru).has(input.publisherId!) : false;
        })
      : [];
    const guruIds = kept.length ? kept : handoffLinks(view, { publisherId: input.publisherId, publicationId }).guruIds;
    // Cleared to nothing: hand the promo back to automatic linking instead of pinning "no links" as staff-set.
    const empty = !input.publisherId && !publicationId && !guruIds.length;
    return setPromoLinks(tx, index, promoId, { publisherId: input.publisherId, publicationId, guruIds }, actorId, { source: empty ? null : "staff" });
  });
  clearRegistryCache();
  if (stored) reteachLinkedPromos([promoId], actorId);
  return stored;
}

// ---------------------------------------------------------------------------------------------------------
// A person sets the links (the promo record's pickers, the review list).

export type ManualLinks = { publisherId: string | null; publicationId: string | null; guruIds: string[] };

/**
 * Set the promo's links as a person chose them. A publication brings its publisher (it has one), and its guru when
 * it has exactly one and none was picked. Marks the promo's links as set by staff, so the job leaves them alone.
 * Returns what was stored.
 */
export async function setPromoLinks(tx: Tx, fullIndex: RegistryIndex, promoId: string, links: ManualLinks, actorId: string | null, options: { source?: "staff" | null } = {}): Promise<ManualLinks | null> {
  // draft-promos: write path by id: sets the links a person chose
  const promo = await tx.promo.findFirst({ where: { id: promoId, deletedAt: null }, select: { id: true, organizationId: true } });
  if (!promo) return null;
  // Ids outside what the promo's organization may see are dropped.
  const index = orgRegistry(fullIndex, promo.organizationId);
  const publicationId = links.publicationId && index.publicationById.has(links.publicationId) ? links.publicationId : null;
  const auto = publicationId ? autoLinksFromPublication(index, publicationId) : null;
  const publisherId = auto?.publisherId ?? (links.publisherId && index.publisherById.has(links.publisherId) ? links.publisherId : null);
  let guruIds = [...new Set(links.guruIds.filter((id) => index.guruById.has(id)))];
  if (!guruIds.length && auto?.guruIds.length) guruIds = auto.guruIds;
  await tx.promo.update({ where: { id: promo.id }, data: { publisherRefId: publisherId, publicationRefId: publicationId, registryLinkSource: options.source === undefined ? "staff" : options.source } });
  await tx.promoGuru.deleteMany({ where: { promoId: promo.id, guruId: { notIn: guruIds } } });
  if (guruIds.length) {
    await tx.promoGuru.createMany({ data: guruIds.map((guruId) => ({ organizationId: promo.organizationId, promoId: promo.id, guruId, source: "staff" })), skipDuplicates: true });
  }
  await closeReviews(tx, promo.id, ["publisher", "publication", "guru"], actorId);
  await refreshPromoTypes(tx, [promo.id], actorId);
  return { publisherId, publicationId, guruIds };
}

/** Set one link from the review list (the other links stay as they are; a guru is added). */
export async function setOneLink(tx: Tx, fullIndex: RegistryIndex, promoId: string, entityType: EntityType, recordId: string, actorId: string | null): Promise<boolean> {
  // draft-promos: write path by id: sets one link from the review list
  const promo = await tx.promo.findFirst({ where: { id: promoId }, select: { id: true, organizationId: true, publisherRefId: true, publicationRefId: true } });
  if (!promo) return false;
  const index = orgRegistry(fullIndex, promo.organizationId);
  if (entityType === "publisher") {
    if (!index.publisherById.has(recordId)) return false;
    // A publication belongs to one publisher: a linked publication under another publisher is unlinked.
    const pubPublisher = promo.publicationRefId ? index.publicationById.get(promo.publicationRefId)?.publisherId ?? null : null;
    const clearPublication = Boolean(promo.publicationRefId) && pubPublisher !== recordId;
    await tx.promo.update({ where: { id: promo.id }, data: { publisherRefId: recordId, ...(clearPublication ? { publicationRefId: null } : {}) } });
  } else if (entityType === "publication") {
    const auto = autoLinksFromPublication(index, recordId);
    if (!auto.publisherId) return false;
    await tx.promo.update({ where: { id: promo.id }, data: { publicationRefId: recordId, publisherRefId: auto.publisherId } });
    if (auto.guruIds.length && !(await tx.promoGuru.count({ where: { promoId: promo.id } }))) {
      await tx.promoGuru.createMany({ data: auto.guruIds.map((guruId) => ({ organizationId: promo.organizationId, promoId: promo.id, guruId, source: "auto" })), skipDuplicates: true });
    }
  } else {
    if (!index.guruById.has(recordId)) return false;
    await tx.promoGuru.createMany({ data: [{ organizationId: promo.organizationId, promoId: promo.id, guruId: recordId, source: "staff" }], skipDuplicates: true });
  }
  await refreshPromoTypes(tx, [promo.id], actorId);
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// Reads for pages.

export type PromoRegistryView = {
  publisher: { id: string; name: string } | null;
  publication: { id: string; name: string; code: string | null; funnel: string | null; /** The type's name (filled by the record page from the publication types list). */ typeLabel?: string } | null;
  gurus: { id: string; name: string; role: string }[];
  /** The old text, shown greyed when a link is missing. */
  legacy: { publisher: string | null; product: string | null; gurus: string[] };
  /** Gurus of the linked publication not linked to the promo (several: the picker suggests them). */
  suggestedGurus: { id: string; name: string }[];
  linkedBy: "auto" | "staff" | null;
};

/**
 * The promo's registry links as one viewing organization may see them (another organization's shared promo): names
 * come from orgRegistry(viewer), so a publisher, publication or guru hidden from the viewer never appears.
 */
export async function loadPromoRegistryFor(promoId: string, viewerOrgId: string): Promise<PromoRegistryView | null> {
  const [index, promo] = await Promise.all([
    loadRegistryIndex(),
    platformTx((tx) =>
      tx.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: { publisher: true, product: true, gurus: true, publisherRefId: true, publicationRefId: true, registryLinkSource: true, guruLinks: { select: { guruId: true, role: true } } } }),
    ),
  ]);
  if (!promo) return null;
  return registryViewOf(orgRegistry(index, viewerOrgId), promo);
}

/** The promo's registry links with names from the registry (platform read). */
export async function loadPromoRegistry(promoId: string): Promise<PromoRegistryView | null> {
  const [index, promo] = await Promise.all([
    loadRegistryIndex(),
    platformTx((tx) =>
      tx.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: { publisher: true, product: true, gurus: true, publisherRefId: true, publicationRefId: true, registryLinkSource: true, guruLinks: { select: { guruId: true, role: true } } } }),
    ),
  ]);
  if (!promo) return null;
  return registryViewOf(index, promo);
}

export function registryViewOf(
  index: RegistryIndex,
  promo: { publisher: string | null; product: string | null; gurus: string[]; publisherRefId: string | null; publicationRefId: string | null; registryLinkSource: string | null; guruLinks: { guruId: string; role: string }[] },
): PromoRegistryView {
  const publisher = promo.publisherRefId ? index.publisherById.get(promo.publisherRefId) : undefined;
  const publication = promo.publicationRefId ? index.publicationById.get(promo.publicationRefId) : undefined;
  const gurus = promo.guruLinks.flatMap((l) => {
    const g = index.guruById.get(l.guruId);
    return g ? [{ id: g.id, name: g.name, role: l.role }] : [];
  });
  const linked = new Set(gurus.map((g) => g.id));
  return {
    publisher: publisher ? { id: publisher.id, name: publisher.name } : null,
    publication: publication ? { id: publication.id, name: publication.name, code: publication.code, funnel: publication.funnel } : null,
    gurus,
    legacy: { publisher: promo.publisher?.trim() || null, product: promo.product?.trim() || null, gurus: promo.gurus.filter((g) => g.trim()) },
    suggestedGurus: publication && publication.guruIds.length > 1 ? publication.guruIds.filter((id) => !linked.has(id)).flatMap((id) => { const g = index.guruById.get(id); return g ? [{ id, name: g.name }] : []; }) : [],
    linkedBy: promo.registryLinkSource === "staff" ? "staff" : promo.registryLinkSource === "auto" ? "auto" : null,
  };
}

/** Registry links of many promos (directory, agents): ids only. */
export async function loadPromoLinks(promoIds: readonly string[]): Promise<Map<string, { publisherId: string | null; publicationId: string | null; guruIds: string[]; bucketSource: string | null }>> {
  const ids = [...new Set(promoIds)];
  if (!ids.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: ids } }, select: { id: true, publisherRefId: true, publicationRefId: true, bucketSource: true, guruLinks: { select: { guruId: true } } } }),
  );
  return new Map(rows.map((r) => [r.id, { publisherId: r.publisherRefId, publicationId: r.publicationRefId, guruIds: r.guruLinks.map((g) => g.guruId), bucketSource: r.bucketSource }]));
}

// ---------------------------------------------------------------------------------------------------------
// Names to show for a promo's publisher and gurus.

export type PromoDisplayNames = { publisher: string | null; gurus: string[] };
type DisplaySource = { publisher: string | null; gurus: string[]; publisherRefId: string | null; guruLinks: { guruId: string; role: string }[] };

/**
 * The publisher and guru names a page shows for a promo: read from the registry by id (promos.publisher_ref_id,
 * promo_gurus with role guru). The old text columns are shown only when the promo has no link of that kind. A link
 * the viewer's registry view does not hold (a hidden or removed record) shows nothing, never the old text.
 */
export function displayNamesOf(index: RegistryIndex, promo: DisplaySource): PromoDisplayNames {
  const publisher = promo.publisherRefId ? (index.publisherById.get(promo.publisherRefId)?.name ?? null) : promo.publisher?.trim() || null;
  const links = promo.guruLinks.filter((l) => l.role === "guru");
  const gurus = promo.guruLinks.length
    ? links.flatMap((l) => {
        const g = index.guruById.get(l.guruId);
        return g ? [g.name] : [];
      })
    : promo.gurus.map((g) => g.trim()).filter(Boolean);
  return { publisher, gurus };
}

/** The promo columns displayNamesOf reads. */
export const DISPLAY_SELECT = { publisher: true, gurus: true, publisherRefId: true, guruLinks: { select: { guruId: true, role: true } } } as const;

/** displayNamesOf for many promos (platform read), as the viewer's organization sees the registry (null: the console). */
export async function loadPromoDisplayNames(promoIds: readonly string[], viewerOrgId: string | null): Promise<Map<string, PromoDisplayNames>> {
  const ids = [...new Set(promoIds)];
  if (!ids.length) return new Map();
  const [index, rows] = await Promise.all([loadRegistryIndex(), platformTx((tx) => tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: ids } }, select: { id: true, ...DISPLAY_SELECT } }))]);
  const view = orgRegistry(index, viewerOrgId);
  return new Map(rows.map((r) => [r.id, displayNamesOf(view, r)]));
}

// ---------------------------------------------------------------------------------------------------------
// What a promo's Brain notes say about its publisher, publication and gurus.

/** The publisher, gurus and product lines of a promo's Brain notes, and its registry ids (null: nothing linked). */
export type PromoBrainMeta = { publisher: string | null; gurus: string[]; product: string | null; registry: string | null };
type BrainMetaSource = DisplaySource & { product: string | null; publicationRefId: string | null };
/** Open review rows' text (Publications → Unlinked promo fields), by kind: what could not be linked yet. */
export type UnlinkedTexts = { publisher: string[]; publication: string[]; guru: string[] };
type BrainMetaFallback = { publisher?: string | null; gurus?: readonly string[]; product?: string | null; unlinked?: Partial<UnlinkedTexts> };

/** How an open review's text is shown in a Brain note: it is not a registry record (yet). */
export const UNLINKED_MARK = " (unlinked)";
const unlinkedOf = (texts: readonly string[] | undefined) => (texts ?? []).map((t) => t.trim()).filter(Boolean).map((t) => `${t}${UNLINKED_MARK}`);

/**
 * A promo's Brain note details from its registry links: the publisher, guru and publication names read from the
 * registry by id, and the ids as the registry's own Brain notes key them (`registry:<type>:<id>`, the
 * publications.brain-sync notes), so the Brain can join the promo to the record. A kind with no link falls back to the
 * text of its open review rows (marked " (unlinked)"), then the promo's legacy text, then the given (typed or detected)
 * text; a kind that is linked never shows text. Only guru-role links count as linked gurus (a copywriter link does not).
 */
export function promoBrainMetaOf(index: RegistryIndex, promo: BrainMetaSource, fallback: BrainMetaFallback = {}): PromoBrainMeta {
  const names = displayNamesOf(index, promo);
  const unlinked = fallback.unlinked ?? {};
  const publisher = promo.publisherRefId ? names.publisher : unlinkedOf(unlinked.publisher)[0] ?? (promo.publisher?.trim() || fallback.publisher?.trim() || null);
  const guruLinked = promo.guruLinks.some((l) => l.role === "guru");
  const reviewGurus = unlinkedOf(unlinked.guru);
  const legacyGurus = promo.gurus.map((g) => g.trim()).filter(Boolean);
  const gurus = guruLinked ? names.gurus : reviewGurus.length ? reviewGurus : legacyGurus.length ? legacyGurus : [...(fallback.gurus ?? [])].map((g) => g.trim()).filter(Boolean);
  const publication = promo.publicationRefId ? index.publicationById.get(promo.publicationRefId) : undefined;
  const product = promo.publicationRefId ? (publication ? publicationLabel(publication) : null) : unlinkedOf(unlinked.publication)[0] ?? (promo.product?.trim() || fallback.product?.trim() || null);
  const key = (type: string, id: string) => `\`registry:${type}:${id}\``;
  const ids = [
    promo.publisherRefId && index.publisherById.has(promo.publisherRefId) ? `publisher ${key("publisher", promo.publisherRefId)}` : null,
    publication ? `publication ${key("publication", publication.id)}` : null,
    ...promo.guruLinks.filter((l) => l.role === "guru" && index.guruById.has(l.guruId)).map((l) => `guru ${key("guru", l.guruId)}`),
  ].filter((x): x is string => Boolean(x));
  return { publisher, gurus, product, registry: ids.length ? ids.join(", ") : null };
}

/** The open review rows' text of these promos, by promo and kind (platform read). */
export async function loadUnlinkedTexts(promoIds: readonly string[]): Promise<Map<string, UnlinkedTexts>> {
  const ids = [...new Set(promoIds)];
  const out = new Map<string, UnlinkedTexts>();
  if (!ids.length) return out;
  const rows = await platformTx((tx) =>
    tx.registryLinkReview.findMany({ where: { promoId: { in: ids }, status: "open" }, orderBy: { createdAt: "asc" }, select: { promoId: true, entityType: true, rawText: true } }),
  );
  for (const r of rows) {
    const entry = out.get(r.promoId) ?? { publisher: [], publication: [], guru: [] };
    if (r.entityType === "publisher" || r.entityType === "publication" || r.entityType === "guru") entry[r.entityType].push(r.rawText);
    out.set(r.promoId, entry);
  }
  return out;
}

/** The columns promoBrainMetaOf reads. */
export const BRAIN_META_SELECT = { ...DISPLAY_SELECT, product: true, publicationRefId: true } as const;

/** promoBrainMetaOf for one promo (platform read), as its own organization sees the registry, with its open reviews. */
export async function loadPromoBrainMeta(promoId: string, organizationId: string, fallback: BrainMetaFallback = {}): Promise<PromoBrainMeta> {
  const [index, row, unlinked] = await Promise.all([
    loadRegistryIndex(),
    platformTx((tx) => tx.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: BRAIN_META_SELECT })),
    loadUnlinkedTexts([promoId]),
  ]);
  const empty = { publisher: null, gurus: [], product: null, publicationRefId: null, publisherRefId: null, guruLinks: [] };
  return promoBrainMetaOf(orgRegistry(index, organizationId), row ?? empty, { ...fallback, unlinked: unlinked.get(promoId) });
}
