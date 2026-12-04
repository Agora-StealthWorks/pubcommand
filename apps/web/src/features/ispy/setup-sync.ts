import { appendOrgAudit, appendPlatformAudit, Prisma } from "@pubcommand/db";
import { clearRegistryCache, loadRegistryIndex, normalizeName, normalizePubCode, readRegistryIndex, refreshPromoTypes, registryForOrg, type RegistryIndex } from "../promo-model/registry-links";
import { parseTypeInput } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { normalizeGuruRole } from "../publications/guru-roles";
import { slugify, uniqueSlug } from "../../../../../modules/pubsetup/fields";
import { ispyDb, type IspyTx } from "./db";
import { ensureSetupEditorsForOrganization, ensureSetupEditorsForRecord, type SetupEditorsResult } from "./setup-editors";

/**
 * Publication Setup ↔ the Publications registry (docs/DATA-MODEL.md, "Publication Setup and the registry").
 *
 * The registry publication (ispy_publications) owns a publication's name, pub code and funnel. A linked Publication
 * Setup record (calendar_publications, via ispy_publications.linked_calendar_publication_id) keeps name and code as
 * columns because the Editorial calendar, send stats and many readers join on calendar_publications.code: they are a
 * cache of the registry record, with the owner's id beside it, kept identical both ways:
 *
 * - "push" (a person saved one side): the other side takes the new name and code. A code that would clash (another
 *   record of the brand, or another publication of the publisher, already has it) is left as it was, with a warning.
 *   A registry name that changes keeps the old one as an alias, so promo text naming it still matches. Publication
 *   Setup only writes to a registry publication whose publisher is linked to the record's organization.
 * - "fill" (merges, provisioning): only missing values are filled (a registry publication with no code takes the
 *   record's code; a registry publication with no type takes its record's old Tier when that names a type). Names
 *   that differ are reported, never overwritten.
 * - "repair" (the nightly job ispy.sync-publication-setup): "fill", except that a record whose Publication Setup push
 *   failed (platform audit ispy.publication.setup_push_failed newer than its last successful sync) and whose name or
 *   code differs is pushed to the registry. Nothing is decided by updatedAt.
 *
 * Names: the registry allows 200 characters, Publication Setup 120. They are compared on the first 120 characters: a
 * longer registry name is written to Publication Setup cut, and the cut name is never pushed back.
 *
 * The publication type (Front-end, Back-end, Pro, Free…) is the registry's alone (ispy_publications.funnel): Publication
 * Setup's Pub type field reads and writes it there (features/publication-types/setup-type.ts) and never keeps a copy.
 * The record's old Tier column is no longer edited or filled. Once, while the registry publication has no type, a Tier
 * that names a type ("Free", "Front-end", "Back-end"; old name "Free / lead gen") gives it that type (fill / repair,
 * only into a publication the record's organization owns). pub_type (the old Type) is left as it is.
 *
 * Editors (pubsetup_editors) link to the registry guru they are (ispy_guru_id), resolved by name or alias among the
 * gurus on the organization's linked publications or publishers. A guru is never created from editor text; no match
 * (or several) leaves the editor unlinked. The other direction (a registry editor guru becomes a Setup editor of the
 * record) is setup-editors.ts, run when a record is made or linked and by the nightly job.
 */

export type SyncMode = "push" | "fill" | "repair";

export type SyncWarningKind =
  | "calendar_code_clash"
  | "calendar_code_invalid"
  | "registry_code_clash"
  | "code_mismatch"
  | "not_owner"
  | "failed"
  /** A publication of an organization's publisher that cannot get its Publication Setup record (ensureSetupRecordInTx). */
  | "setup_no_brand"
  | "setup_no_code"
  | "setup_record_taken"
  /** The registry publication is linked to another organization than its publisher's: never moved. */
  | "setup_org_mismatch";
export type SyncWarning = { kind: SyncWarningKind; message: string };

/** Publication Setup's code format (modules/pubsetup/fields.ts). */
const SETUP_CODE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;
const NAME_MAX = 120;

/** Old Tier names that name a publication type differently. */
const LEGACY_TIER_TYPE: Record<string, string> = { "free / lead gen": "Free" };

export const FAILED_MESSAGE = "Publications record not updated; it will be retried tonight.";

export type PairSync = {
  organizationId: string;
  brandId: string;
  calendarPublicationId: string;
  ispyPublicationId: string;
  /** Fields changed on the Publication Setup record: field → [from, to]. */
  setup: Record<string, [string | null, string | null]>;
  /** Fields changed on the registry publication. */
  registry: Record<string, [string | null, string | null]>;
  issuesRepointed: number;
  listMappingsRepointed: number;
  calendarPromosRepointed: number;
  /** Set when a name differs and was left alone (fill / repair). */
  nameMismatch: { calendarName: string; registryName: string } | null;
  /** True when the nightly repair pushed the record to the registry. */
  repaired: boolean;
  warnings: SyncWarning[];
};

/** What a push returns: the pair (null when not linked), the warnings to show, and a Publication Setup record it made. */
export type SyncReport = { pair: PairSync | null; warnings: SyncWarning[]; setupRecord?: SetupRecordResult };

type Pair = {
  pub: { id: string; name: string; aliases: string[]; code: string | null; funnel: string | null; publisherId: string; updatedAt: Date; publisher: { linkedOrganizationId: string | null } };
  record: { id: string; organizationId: string; brandId: string; name: string; code: string; tier: string | null; updatedAt: Date };
};

async function readPair(tx: IspyTx, where: { ispyPublicationId?: string; calendarPublicationId?: string }): Promise<Pair | null> {
  const pub = await tx.ispyPublication.findFirst({
    where: { deletedAt: null, ...(where.ispyPublicationId ? { id: where.ispyPublicationId } : { linkedCalendarPublicationId: where.calendarPublicationId }) },
    select: { id: true, name: true, aliases: true, code: true, funnel: true, publisherId: true, updatedAt: true, linkedCalendarPublicationId: true, publisher: { select: { linkedOrganizationId: true } } },
  });
  if (!pub?.linkedCalendarPublicationId) return null;
  // Archived (soft-deleted) records are left alone.
  const record = await tx.calendarPublication.findFirst({ where: { id: pub.linkedCalendarPublicationId, deletedAt: null }, select: { id: true, organizationId: true, brandId: true, name: true, code: true, tier: true, updatedAt: true } });
  return record ? { pub, record } : null;
}

export type PubCodeRepoint = { issues: number; listMappings: number; calendarPromos: number };

/**
 * Issues, list mappings (calendar_list_mappings.pub_code) and calendar promos (calendar_promos.product) point at a
 * publication by code: keep them attached when the code changes. A Publication Setup save and the registry sync both
 * call this, inside the same transaction as the code change.
 */
export async function repointPubCode(tx: IspyTx, brandId: string, from: string, to: string): Promise<PubCodeRepoint> {
  if (from === to) return { issues: 0, listMappings: 0, calendarPromos: 0 };
  const issues = (await tx.calendarIssue.updateMany({ where: { brandId, publicationCode: from }, data: { publicationCode: to } })).count;
  const listMappings = (await tx.calendarListMapping.updateMany({ where: { brandId, pubCode: from }, data: { pubCode: to } })).count;
  const calendarPromos = (await tx.calendarPromo.updateMany({ where: { brandId, product: from }, data: { product: to } })).count;
  return { issues, listMappings, calendarPromos };
}

function aliasesWith(aliases: string[], oldName: string, newName: string): string[] {
  if (normalizeName(oldName) === normalizeName(newName) || aliases.some((a) => normalizeName(a) === normalizeName(oldName))) return aliases;
  return [...aliases, oldName];
}

/** The registry name as Publication Setup can hold it (first 120 characters). */
const setupNameOf = (name: string) => name.trim().slice(0, NAME_MAX).trim();

/**
 * One linked pair, inside an iSpy transaction. `from` is the side a person saved (push) or "both" (fill / repair).
 * Returns null when the publication is not linked to a live record.
 */
export async function syncPair(
  tx: IspyTx,
  where: { ispyPublicationId?: string; calendarPublicationId?: string },
  mode: SyncMode,
  from: "registry" | "setup" | "both",
  options: { failedPushes?: ReadonlySet<string> } = {},
): Promise<PairSync | null> {
  const pair = await readPair(tx, where);
  if (!pair) return null;
  const { pub, record } = pair;
  const out: PairSync = { organizationId: record.organizationId, brandId: record.brandId, calendarPublicationId: record.id, ispyPublicationId: pub.id, setup: {}, registry: {}, issuesRepointed: 0, listMappingsRepointed: 0, calendarPromosRepointed: 0, nameMismatch: null, repaired: false, warnings: [] };
  const setupData: { name?: string; code?: string; tier?: null } = {};
  const registryData: { name?: string; aliases?: string[]; code?: string; funnel?: string } = {};

  const registryName = pub.name.trim();
  const setupName = record.name.trim();
  const nameDiffers = Boolean(registryName) && setupNameOf(registryName) !== setupName;
  const registryCode = pub.code ? normalizePubCode(pub.code) : null;
  const setupCodeAsRegistry = normalizePubCode(record.code) || null;
  const codeDiffers = Boolean(registryCode && setupCodeAsRegistry && registryCode !== setupCodeAsRegistry);

  // Publication Setup only writes to a registry publication its organization owns.
  const ownsRegistry = pub.publisher.linkedOrganizationId === record.organizationId;
  // The nightly repair: a record whose push failed (and not synced since), and they differ → a push from setup.
  let direction = from;
  let pushing = mode === "push";
  if (mode === "repair" && ownsRegistry && (nameDiffers || codeDiffers) && options.failedPushes?.has(record.id)) {
    direction = "setup";
    pushing = true;
    out.repaired = true;
  }
  if (direction === "setup" && pushing && !ownsRegistry && (nameDiffers || codeDiffers || !registryCode)) {
    out.warnings.push({ kind: "not_owner", message: `${pub.name} in Publications belongs to another organization's publisher, so it was not changed.` });
  }

  // Name.
  if (nameDiffers) {
    if (pushing && direction === "registry") setupData.name = setupNameOf(registryName);
    else if (pushing && direction === "setup" && setupName) {
      if (ownsRegistry) {
        registryData.name = setupName;
        registryData.aliases = aliasesWith(pub.aliases, pub.name, setupName);
      } else out.nameMismatch = { calendarName: record.name, registryName: pub.name };
    } else out.nameMismatch = { calendarName: record.name, registryName: pub.name };
  }

  // Code: registry → record.
  if (pushing && direction === "registry" && registryCode && registryCode !== setupCodeAsRegistry) {
    // The registry's code becomes the record's, unless it does not fit Publication Setup or another record has it.
    const clash = await tx.calendarPublication.findFirst({ where: { brandId: record.brandId, code: registryCode, id: { not: record.id } }, select: { name: true } });
    if (!SETUP_CODE.test(registryCode)) out.warnings.push({ kind: "calendar_code_invalid", message: `Code ${registryCode} does not fit Publication Setup, so ${record.name} keeps ${record.code}.` });
    else if (clash) out.warnings.push({ kind: "calendar_code_clash", message: `Code ${registryCode} is already used by ${clash.name} in Publication Setup, so ${record.name} keeps ${record.code}.` });
    else setupData.code = registryCode;
  }
  // Code: record → registry (a push from setup, or filling a registry publication with no code; never when staff
  // saved the registry side, so staff can clear a code). Only into a publication the record's organization owns.
  const pushSetupCode = pushing && direction === "setup" && setupCodeAsRegistry && setupCodeAsRegistry !== registryCode;
  const fillRegistryCode = direction !== "registry" && !registryCode && setupCodeAsRegistry;
  if ((pushSetupCode || fillRegistryCode) && ownsRegistry) {
    const clash = await tx.ispyPublication.findFirst({ where: { publisherId: pub.publisherId, code: setupCodeAsRegistry, deletedAt: null, id: { not: pub.id } }, select: { name: true } });
    if (clash) out.warnings.push({ kind: "registry_code_clash", message: `${clash.name} already has the pub code ${setupCodeAsRegistry} in Publications, so ${pub.name} keeps ${registryCode ?? "no code"} there.` });
    else registryData.code = setupCodeAsRegistry!;
  } else if (!pushing && codeDiffers) {
    out.warnings.push({ kind: "code_mismatch", message: `${record.name} has code ${record.code} in Publication Setup and ${registryCode} in Publications.` });
  }

  // Old Tier → type, once: only into a registry publication with no type (never when staff saved the registry side),
  // then the Tier is cleared, so a type someone clears later is never brought back from it.
  const tier = (record.tier ?? "").trim();
  if (tier && ownsRegistry) {
    if (!pub.funnel && direction !== "registry") {
      const parsed = parseTypeInput(await loadPublicationTypes(), LEGACY_TIER_TYPE[tier.toLowerCase()] ?? tier);
      if ("key" in parsed && parsed.key) registryData.funnel = parsed.key;
    }
    setupData.tier = null;
  }

  if (Object.keys(setupData).length) {
    await tx.calendarPublication.update({ where: { id: record.id }, data: setupData });
    if (setupData.code) {
      const moved = await repointPubCode(tx, record.brandId, record.code, setupData.code);
      out.issuesRepointed = moved.issues;
      out.listMappingsRepointed = moved.listMappings;
      out.calendarPromosRepointed = moved.calendarPromos;
    }
    if (setupData.name) out.setup.name = [record.name, setupData.name];
    if (setupData.code) out.setup.code = [record.code, setupData.code];
    if (setupData.tier === null) out.setup.tier = [record.tier, null];
  }
  if (Object.keys(registryData).length) {
    await tx.ispyPublication.update({ where: { id: pub.id }, data: registryData });
    if (registryData.name) out.registry.name = [pub.name, registryData.name];
    if (registryData.code) out.registry.code = [pub.code, registryData.code];
    if (registryData.funnel) {
      out.registry.funnel = [pub.funnel, registryData.funnel];
      // Promos linked to it take the new type (front-end / back-end, graded or not).
      // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
      const promos = await tx.promo.findMany({ where: { publicationRefId: pub.id }, select: { id: true } });
      await refreshPromoTypes(tx, promos.map((p) => p.id));
    }
  }
  return out;
}

const changed = (r: PairSync) => Object.keys(r.setup).length > 0 || Object.keys(r.registry).length > 0;

/** Audit a pair's changes on the record's organization (calendar_publication), and the registry side on the platform. */
async function auditPair(r: PairSync, actorId: string | null, reason: string): Promise<void> {
  if (Object.keys(r.setup).length || r.warnings.length) {
    await appendOrgAudit(r.organizationId, {
      actorId,
      action: "pubsetup.publication.registry_synced",
      targetType: "calendar_publication",
      targetId: r.calendarPublicationId,
      metadata: { reason, registryPublicationId: r.ispyPublicationId, changed: r.setup, issuesRepointed: r.issuesRepointed, listMappingsRepointed: r.listMappingsRepointed, calendarPromosRepointed: r.calendarPromosRepointed, warnings: r.warnings.map((w) => w.kind) },
    }).catch((error: unknown) => console.error("[setup-sync] org audit failed", error));
  }
  if (Object.keys(r.registry).length) {
    await appendPlatformAudit({ actorId, action: "ispy.publication.setup_synced", targetType: "ispy_publication", targetId: r.ispyPublicationId, metadata: { reason, calendarPublicationId: r.calendarPublicationId, changed: r.registry } }).catch(
      (error: unknown) => console.error("[setup-sync] platform audit failed", error),
    );
  }
}

/** Warnings nobody sees in a notice (creation and import follow-ups, the nightly job): kept on the platform audit. */
async function auditWarnings(targetType: string, targetId: string, warnings: SyncWarning[], actorId: string | null, reason: string): Promise<void> {
  if (!warnings.length) return;
  await appendPlatformAudit({ actorId, action: "ispy.publication_setup.sync_warning", targetType, targetId, metadata: { reason, kinds: warnings.map((w) => w.kind) } }).catch((error: unknown) =>
    console.error("[setup-sync] warning audit failed", error),
  );
}

/** After a sync changed a record's name, code or old Tier: re-teach the Brain and refresh the brand's websites (as a Setup save does). */
async function refreshSetupSide(r: PairSync, actorId: string | null): Promise<void> {
  if (!Object.keys(r.setup).length) return;
  await refreshRecord(r.organizationId, r.brandId, r.calendarPublicationId, actorId);
}

export async function refreshRecord(organizationId: string, brandId: string, calendarPublicationId: string, actorId: string | null): Promise<void> {
  try {
    const [{ refreshPublication }, { notifyBrandSites }] = await Promise.all([import("../pubsetup/teach"), import("../websites/api")]);
    await refreshPublication({ organizationId, brandId, publicationId: calendarPublicationId, actorId });
    await notifyBrandSites(organizationId, brandId);
  } catch (error) {
    console.error("[setup-sync] refresh after sync failed", calendarPublicationId, error);
  }
}

// ── A registry publication with no Publication Setup record ─────────────────────────────────────────────

export type SetupRecordResult =
  | { action: "none" }
  | { action: "skipped"; warning: SyncWarning }
  | { action: "created" | "linked"; organizationId: string; brandId: string; calendarPublicationId: string; editors?: SetupEditorsResult };

const NO_RECORD: SetupRecordResult = { action: "none" };
const skipped = (kind: SyncWarningKind, message: string): SetupRecordResult => ({ action: "skipped", warning: { kind, message } });

/**
 * Inside an iSpy transaction: a live registry publication whose publisher is linked to an organization, and which has no
 * Publication Setup record, gets one. The organization's wiki, VidRipper's publication list and every other reader of
 * Publication Setup only see publications that have a record, so without this a publication added in Console →
 * Publications never reaches them.
 *
 * - Its brand: the registry brand's linked PubCommand brand, else the publisher's linked brand, else the organization's
 *   only brand. None of those: skipped (setup_no_brand).
 * - The publication's own organization link wins: one already linked to another organization than its publisher's
 *   (or to a brand outside that organization) is skipped (setup_org_mismatch) and never moved.
 * - A live record of that brand with the same pub code, or the same name (or alias), is linked instead of making a
 *   second one (one record per real thing). One that another registry publication already holds: skipped
 *   (setup_record_taken: use Merge). A same-name record with a different pub code is not surely the same publication:
 *   skipped (code_mismatch), so a later push never overwrites that record's code.
 * - Otherwise a record is made with the name (first 120 characters) and the pub code (its type stays the registry's). Publication
 *   Setup needs a code: none (or one that does not fit its format) is skipped (setup_no_code). A code an archived record
 *   of the brand holds is skipped (calendar_code_clash: restore that record instead).
 *
 * Never touches a publication that already points at a record (even an archived one), so a record staff archived is
 * never brought back.
 */
export async function ensureSetupRecordInTx(tx: IspyTx, ispyPublicationId: string, actorId: string | null): Promise<SetupRecordResult> {
  const pub = await tx.ispyPublication.findFirst({
    where: { id: ispyPublicationId, deletedAt: null },
    select: {
      id: true,
      name: true,
      aliases: true,
      code: true,
      funnel: true,
      brandId: true,
      publisherId: true,
      linkedCalendarPublicationId: true,
      linkedOrganizationId: true,
      linkedBrandId: true,
      brand: { select: { linkedBrandId: true, deletedAt: true } },
      publisher: { select: { linkedOrganizationId: true, linkedBrandId: true, deletedAt: true } },
    },
  });
  if (!pub || pub.linkedCalendarPublicationId) return NO_RECORD;
  const organizationId = pub.publisher.linkedOrganizationId;
  if (!organizationId || pub.publisher.deletedAt) return NO_RECORD;
  const org = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { name: true, brands: { select: { id: true } } } });
  if (!org) return NO_RECORD;
  const orgBrands = new Set(org.brands.map((b) => b.id));
  // The publication's own links are never moved to another organization (or a brand outside it).
  if ((pub.linkedOrganizationId && pub.linkedOrganizationId !== organizationId) || (pub.linkedBrandId && !orgBrands.has(pub.linkedBrandId))) {
    return skipped("setup_org_mismatch", `${pub.name} is linked to another organization than its publisher's (${org.name}), so it was not added to ${org.name}'s wiki: fix its organization link first.`);
  }
  const candidates = [pub.linkedBrandId, pub.brand && !pub.brand.deletedAt ? pub.brand.linkedBrandId : null, pub.publisher.linkedBrandId, org.brands.length === 1 ? org.brands[0]!.id : null];
  const brandId = candidates.find((id): id is string => Boolean(id && orgBrands.has(id))) ?? null;
  if (!brandId) return skipped("setup_no_brand", `${pub.name} is not in ${org.name}'s wiki yet: give it a brand linked to one of ${org.name}'s brands.`);

  const records = await tx.calendarPublication.findMany({ where: { brandId }, select: { id: true, name: true, code: true, slug: true, deletedAt: true } });
  const code = pub.code ? normalizePubCode(pub.code) || null : null;
  const names = new Set([pub.name, ...pub.aliases].map(normalizeName));
  const live = records.filter((r) => !r.deletedAt);
  const match = live.find((r) => code !== null && r.code === code) ?? live.find((r) => names.has(normalizeName(r.name)));
  // A same-name record with another code: not linked (a push would overwrite that record's code).
  if (match && code !== null && match.code && normalizePubCode(match.code) !== code) {
    return skipped("code_mismatch", `${match.name} in ${org.name}'s Publication Setup has the pub code ${match.code}, not ${code}, so ${pub.name} was not linked to it: fix the code on one side, or use Merge.`);
  }
  const link = async (calendarPublicationId: string) => {
    // Its registry brand, when it has none: the publisher's registry brand linked to that PubCommand brand.
    const ispyBrand = pub.brandId ? null : await tx.ispyBrand.findFirst({ where: { publisherId: pub.publisherId, linkedBrandId: brandId, deletedAt: null }, select: { id: true } });
    await tx.ispyPublication.update({
      where: { id: pub.id },
      // Its own organization and brand links are only filled, never changed (checked above).
      data: { linkedCalendarPublicationId: calendarPublicationId, ...(pub.linkedBrandId ? {} : { linkedBrandId: brandId }), ...(pub.linkedOrganizationId ? {} : { linkedOrganizationId: organizationId }), ...(ispyBrand ? { brandId: ispyBrand.id } : {}) },
    });
  };
  if (match) {
    const holder = await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: match.id }, select: { name: true } });
    if (holder) return skipped("setup_record_taken", `${match.name} (${match.code}) in ${org.name}'s Publication Setup is already the publication ${holder.name}: use Merge to make them one.`);
    await link(match.id);
    return { action: "linked", organizationId, brandId, calendarPublicationId: match.id };
  }
  if (!code || !SETUP_CODE.test(code)) return skipped("setup_no_code", `Add a pub code to ${pub.name} so it gets its Publication Setup record and appears in ${org.name}'s wiki and VidRipper.`);
  const archived = records.find((r) => r.code === code);
  if (archived) return skipped("calendar_code_clash", `${code} belongs to the archived Publication Setup record ${archived.name}: restore it there instead.`);
  const slug = uniqueSlug(slugify(pub.name) || "publication", records.map((r) => r.slug).filter((s): s is string => Boolean(s)));
  const created = await tx.calendarPublication.create({
    data: { organizationId, brandId, code, name: setupNameOf(pub.name), slug, createdById: actorId },
    select: { id: true },
  });
  await link(created.id);
  return { action: "created", organizationId, brandId, calendarPublicationId: created.id };
}

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
const SETUP_RECORD_FAILED = { action: "skipped", warning: { kind: "failed", message: "Publication Setup record not made; save again to retry." } } as const satisfies SetupRecordResult;

/**
 * ensureSetupRecordInTx in its own transaction, then the audit (the record on its organization, the registry side on
 * the platform), the registry cache, the record's Brain note and the brand's websites. A unique violation (a
 * concurrent save or the nightly job made the record first) re-runs the match once, which links the record now there;
 * any other failure, or a second violation, returns a "failed" warning (audited). Never throws.
 */
export async function ensureSetupRecord(ispyPublicationId: string, actorId: string | null, reason = "registry_saved"): Promise<SetupRecordResult> {
  let r: SetupRecordResult | null = null;
  for (let attempt = 0; attempt < 2 && !r; attempt++) {
    try {
      r = await ispyDb((tx) => ensureSetupRecordInTx(tx, ispyPublicationId, actorId), { timeout: 60_000 });
    } catch (error) {
      if (attempt === 0 && isUniqueViolation(error)) continue;
      console.error("[setup-sync] setup record failed", ispyPublicationId, error);
      await auditWarnings("ispy_publication", ispyPublicationId, [SETUP_RECORD_FAILED.warning], actorId, reason);
      return SETUP_RECORD_FAILED;
    }
  }
  if (!r) return SETUP_RECORD_FAILED;
  if (r.action !== "created" && r.action !== "linked") return r;
  clearRegistryCache();
  await appendOrgAudit(r.organizationId, {
    actorId,
    action: r.action === "created" ? "pubsetup.publication.created" : "pubsetup.publication.registry_linked",
    targetType: "calendar_publication",
    targetId: r.calendarPublicationId,
    metadata: { via: "publications_registry", reason, registryPublicationId: ispyPublicationId },
  }).catch((error: unknown) => console.error("[setup-sync] org audit failed", error));
  await appendPlatformAudit({
    actorId,
    action: r.action === "created" ? "ispy.publication.setup_record_created" : "ispy.publication.setup_record_linked",
    targetType: "ispy_publication",
    targetId: ispyPublicationId,
    metadata: { reason, organizationId: r.organizationId, brandId: r.brandId, calendarPublicationId: r.calendarPublicationId },
  }).catch((error: unknown) => console.error("[setup-sync] platform audit failed", error));
  await refreshRecord(r.organizationId, r.brandId, r.calendarPublicationId, actorId);
  // The publication's editor gurus become the record's editors (setup-editors.ts).
  const editors = await ensureSetupEditorsForRecord(r.calendarPublicationId, actorId, reason);
  return { ...r, editors };
}

/** The notice line for a Publication Setup record a save made or linked (null otherwise). */
export function setupRecordNotice(r: SetupRecordResult | undefined): string | null {
  if (r?.action === "created") return "Added to the organization's Publication Setup and wiki.";
  if (r?.action === "linked") return "Linked to its Publication Setup record.";
  return null;
}

/**
 * Console → Publications saved a registry publication ("push"), or a merge moved its link ("fill"): its record takes
 * the name and code; the Brain and the brand's websites are refreshed when the record changed. On a push
 * a person made, a publication of an organization's publisher that has no record first gets one (ensureSetupRecord).
 * Automatic pushes (the auto-map job) pass `createSetupRecord: false`: they only update a record that exists, so an
 * old publication left out of Publication Setup on purpose is not given one (only the nightly 14-day catch-up does).
 */
export async function pushRegistryToSetup(ispyPublicationId: string, actorId: string | null, mode: SyncMode = "push", options: { createSetupRecord?: boolean } = {}): Promise<SyncReport> {
  const create = mode === "push" && (options.createSetupRecord ?? true);
  const setupRecord = create ? await ensureSetupRecord(ispyPublicationId, actorId) : NO_RECORD;
  const recordWarnings = setupRecord.action === "skipped" ? [setupRecord.warning] : [];
  try {
    const r = await ispyDb((tx) => syncPair(tx, { ispyPublicationId }, mode, mode === "push" ? "registry" : "both"), { timeout: 60_000 });
    if (!r) return { pair: null, warnings: recordWarnings, setupRecord };
    if (Object.keys(r.registry).length) clearRegistryCache();
    await auditPair(r, actorId, mode === "push" ? "registry_saved" : "registry_linked");
    await refreshSetupSide(r, actorId);
    return { pair: r, warnings: [...recordWarnings, ...r.warnings], setupRecord };
  } catch (error) {
    console.error("[setup-sync] push to setup failed", ispyPublicationId, error);
    await auditWarnings("ispy_publication", ispyPublicationId, [{ kind: "failed", message: "" }], actorId, "registry_saved");
    return { pair: null, warnings: [...recordWarnings, { kind: "failed", message: "Publication Setup record not updated; save again to retry." }], setupRecord };
  }
}

/**
 * Publication Setup saved a record ("push"), or created / imported one ("fill"): its registry publication takes the
 * name and code. A failure returns a "failed" warning; the nightly job repairs it. Never throws.
 */
export async function pushSetupToRegistry(calendarPublicationId: string, actorId: string | null, mode: SyncMode = "push", options: { auditWarnings?: boolean } = {}): Promise<SyncReport> {
  try {
    const r = await ispyDb((tx) => syncPair(tx, { calendarPublicationId }, mode, mode === "push" ? "setup" : "both"), { timeout: 60_000 });
    if (!r) return { pair: null, warnings: [] };
    if (Object.keys(r.registry).length) clearRegistryCache();
    await auditPair(r, actorId, mode === "push" ? "setup_saved" : "setup_created");
    if (options.auditWarnings) await auditWarnings("calendar_publication", calendarPublicationId, r.warnings, actorId, mode === "push" ? "setup_saved" : "setup_created");
    return { pair: r, warnings: r.warnings };
  } catch (error) {
    console.error("[setup-sync] push to registry failed", calendarPublicationId, error);
    // The nightly job repairs exactly the records with a failed push newer than their last successful sync.
    await appendPlatformAudit({ actorId, action: "ispy.publication.setup_push_failed", targetType: "calendar_publication", targetId: calendarPublicationId, metadata: { mode } }).catch((e: unknown) =>
      console.error("[setup-sync] failure audit failed", e),
    );
    return { pair: null, warnings: [{ kind: "failed", message: FAILED_MESSAGE }] };
  }
}

/** The warning messages, for a notice. */
export const warningText = (warnings: readonly SyncWarning[]): string[] => warnings.map((w) => w.message).filter(Boolean);

// ── Editors → registry gurus ──────────────────────────────────────────────────────────────────────────────

export type EditorLink = { guruId: string | null; linked: boolean; guruPublicationsAdded: number };

/**
 * The registry guru an editor's name names; null when none or several. Only gurus on one of the organization's linked
 * registry publications or publishers count: a guru with no publisher, or a namesake at another publisher, is never
 * linked by name alone.
 */
export function matchEditorGuru(index: RegistryIndex, name: string, context: { publisherIds: readonly string[]; publicationIds: readonly string[] }): string | null {
  const key = normalizeName(name);
  if (!key) return null;
  const pubs = new Set(context.publicationIds);
  const publishers = new Set(context.publisherIds);
  const mine = (g: RegistryIndex["gurus"][number]) =>
    g.publicationIds.some((id) => pubs.has(id)) || (g.publisherId !== null && publishers.has(g.publisherId));
  let pool = index.gurus.filter((g) => [g.name, ...g.aliases].some((n) => normalizeName(n) === key) && mine(g));
  if (pool.length > 1) {
    const onPubs = pool.filter((g) => g.publicationIds.some((id) => pubs.has(id)));
    if (onPubs.length) pool = onPubs;
  }
  return pool.length === 1 ? pool[0]!.id : null;
}

type EditorLinkInTx = EditorLink & { organizationId: string; publicationIds: string[] };

/**
 * Inside an iSpy transaction: resolve the editor's guru when it has none (never overwrites one), then make sure the
 * guru is linked (ispy_guru_publications) to the registry publication of every linked record the editor writes for.
 */
export async function linkEditorInTx(tx: IspyTx, index: RegistryIndex, editorId: string): Promise<EditorLinkInTx | null> {
  const editor = await tx.pubEditor.findUnique({ where: { id: editorId }, select: { id: true, organizationId: true, name: true, ispyGuruId: true, deletedAt: true, publicationLinks: { select: { publicationId: true, role: true } } } });
  if (!editor) return null;
  const recordIds = editor.publicationLinks.map((l) => l.publicationId);
  const registryPubs = recordIds.length
    ? await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { in: recordIds }, deletedAt: null }, select: { id: true, linkedCalendarPublicationId: true } })
    : [];
  let guruId = editor.ispyGuruId;
  let linked = false;
  if (!guruId && !editor.deletedAt) {
    const publisherIds = (await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: editor.organizationId, deletedAt: null }, select: { id: true } })).map((p) => p.id);
    guruId = matchEditorGuru(registryForOrg(index, editor.organizationId), editor.name, { publisherIds, publicationIds: registryPubs.map((p) => p.id) });
    if (guruId) {
      await tx.pubEditor.update({ where: { id: editor.id }, data: { ispyGuruId: guruId } });
      linked = true;
    }
  }
  let guruPublicationsAdded = 0;
  let publicationIds: string[] = [];
  if (guruId && registryPubs.length) {
    const have = new Set((await tx.ispyGuruPublication.findMany({ where: { guruId, publicationId: { in: registryPubs.map((p) => p.id) } }, select: { publicationId: true } })).map((l) => l.publicationId));
    const missing = registryPubs.filter((p) => !have.has(p.id));
    const roleOf = new Map(editor.publicationLinks.map((l) => [l.publicationId, l.role]));
    if (missing.length) {
      const made = await tx.ispyGuruPublication.createMany({
        data: missing.map((p) => {
          // Publication Setup's lead / co-editor are editors; contributor, analyst and guest contribute.
          return { guruId: guruId!, publicationId: p.id, role: normalizeGuruRole(roleOf.get(p.linkedCalendarPublicationId!) ?? "lead"), source: "auto" };
        }),
        skipDuplicates: true,
      });
      guruPublicationsAdded = made.count;
      publicationIds = missing.map((p) => p.id);
    }
  }
  return { organizationId: editor.organizationId, guruId, linked, guruPublicationsAdded, publicationIds };
}

/** Audits one editor's link: on the organization (the editor) and, for new guru ↔ publication rows, on the platform. */
async function auditEditorLink(editorId: string, r: EditorLinkInTx, actorId: string | null, reason: string): Promise<void> {
  if (!r.linked && !r.guruPublicationsAdded) return;
  await appendOrgAudit(r.organizationId, { actorId, action: "pubsetup.editor.guru_linked", targetType: "pubsetup_editor", targetId: editorId, metadata: { guruId: r.guruId, newLink: r.linked, guruPublicationsAdded: r.guruPublicationsAdded, reason } }).catch(
    (error: unknown) => console.error("[setup-sync] editor audit failed", error),
  );
  if (r.guruPublicationsAdded && r.guruId) {
    await appendPlatformAudit({ actorId, action: "ispy.guru.publications_linked", targetType: "ispy_guru", targetId: r.guruId, metadata: { reason, editorId, publicationIds: r.publicationIds } }).catch((error: unknown) =>
      console.error("[setup-sync] guru audit failed", error),
    );
  }
}

/** After an editor is saved or linked to a publication. Audited when anything changed. Never throws. */
export async function linkEditorToGuru(editorId: string, actorId: string | null): Promise<EditorLink | null> {
  try {
    const index = await loadRegistryIndex();
    const r = await ispyDb((tx) => linkEditorInTx(tx, index, editorId), { timeout: 60_000 });
    if (!r) return null;
    if (r.linked || r.guruPublicationsAdded) clearRegistryCache();
    await auditEditorLink(editorId, r, actorId, "editor_saved");
    return { guruId: r.guruId, linked: r.linked, guruPublicationsAdded: r.guruPublicationsAdded };
  } catch (error) {
    console.error("[setup-sync] editor guru link failed", editorId, error);
    return null;
  }
}

export type EditorRelease = { guruId: string | null; removed: string[]; downgraded: string[]; upgraded: string[] };

/**
 * After an editor's Publication Setup links change (unlinked from a record, lead <-> contributor, archived or restored):
 * the editor's guru's `auto` links (ispy_guru_publications) to the registry publications of those records follow what
 * Publication Setup now says. Only the given records are looked at, and only `auto` rows: a `staff` row is never
 * touched. The wanted role on a record is the best role among the organization's live editors linked to the same guru
 * (lead / co-editor -> editor, anything else -> contributor). No live editor there any more: the row is removed, or kept
 * as a contributor when the guru has a list of that publication (its mail still names it). Missing rows are left to
 * `linkEditorInTx` (it makes them). Audited on the platform (`ispy.guru.publications_released`) and on the organization
 * (`pubsetup.editor.guru_links_updated`). Never throws.
 */
export async function releaseEditorGuruLinks(editorId: string, calendarPublicationIds: readonly string[], actorId: string | null): Promise<EditorRelease | null> {
  if (!calendarPublicationIds.length) return null;
  try {
    const r = await ispyDb(
      async (tx) => {
        const editor = await tx.pubEditor.findUnique({ where: { id: editorId }, select: { organizationId: true, ispyGuruId: true } });
        if (!editor?.ispyGuruId) return null;
        const guruId = editor.ispyGuruId;
        const done = { organizationId: editor.organizationId, guruId, removed: [] as string[], downgraded: [] as string[], upgraded: [] as string[] };
        // Only this organization's records (a record belongs to one organization).
        const records = (await tx.calendarPublication.findMany({ where: { id: { in: [...calendarPublicationIds] }, organizationId: editor.organizationId }, select: { id: true } })).map((c) => c.id);
        if (!records.length) return done;
        const pubs = await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { in: records } }, select: { id: true, linkedCalendarPublicationId: true } });
        if (!pubs.length) return done;
        const rows = await tx.ispyGuruPublication.findMany({ where: { guruId, publicationId: { in: pubs.map((p) => p.id) }, source: "auto" }, select: { publicationId: true, role: true } });
        if (!rows.length) return done;
        // What Publication Setup says now: every live editor of the organization that is this guru.
        const links = await tx.pubPublicationEditor.findMany({
          where: { organizationId: editor.organizationId, publicationId: { in: records }, editor: { ispyGuruId: guruId, deletedAt: null } },
          select: { publicationId: true, role: true },
        });
        const wanted = new Map<string, "editor" | "contributor">();
        for (const l of links) if (wanted.get(l.publicationId) !== "editor") wanted.set(l.publicationId, normalizeGuruRole(l.role));
        const recordOf = new Map(pubs.map((p) => [p.id, p.linkedCalendarPublicationId!]));
        const listed = new Set(
          (
            await tx.ispyGuruList.findMany({
              where: { guruId, isIgnored: false, list: { publicationId: { in: rows.map((x) => x.publicationId) }, deletedAt: null } },
              select: { list: { select: { publicationId: true } } },
            })
          ).map((g) => g.list.publicationId!),
        );
        for (const row of rows) {
          const want = wanted.get(recordOf.get(row.publicationId)!) ?? (listed.has(row.publicationId) ? "contributor" : null);
          // Conditional on source, so a person's change made meanwhile wins.
          const where = { guruId, publicationId: row.publicationId, source: "auto" };
          if (!want) {
            if ((await tx.ispyGuruPublication.deleteMany({ where })).count) done.removed.push(row.publicationId);
          } else if (want !== normalizeGuruRole(row.role)) {
            if ((await tx.ispyGuruPublication.updateMany({ where, data: { role: want } })).count) (want === "editor" ? done.upgraded : done.downgraded).push(row.publicationId);
          }
        }
        return done;
      },
      { timeout: 60_000 },
    );
    if (!r) return null;
    const { organizationId, ...release } = r;
    if (release.removed.length || release.downgraded.length || release.upgraded.length) {
      clearRegistryCache();
      const metadata = { editorId, removed: release.removed, downgraded: release.downgraded, upgraded: release.upgraded };
      await appendPlatformAudit({ actorId, action: "ispy.guru.publications_released", targetType: "ispy_guru", targetId: release.guruId, metadata }).catch((error: unknown) =>
        console.error("[setup-sync] guru release audit failed", error),
      );
      await appendOrgAudit(organizationId, { actorId, action: "pubsetup.editor.guru_links_updated", targetType: "pubsetup_editor", targetId: editorId, metadata: { guruId: release.guruId, ...metadata } }).catch(
        (error: unknown) => console.error("[setup-sync] editor release audit failed", error),
      );
    }
    return release;
  } catch (error) {
    console.error("[setup-sync] editor guru release failed", editorId, error);
    return null;
  }
}

/** The editor's registry guru, for the editor page (read-only). */
export async function registryGuruOf(editorId: string): Promise<{ id: string; name: string } | null> {
  return ispyDb(async (tx) => {
    const editor = await tx.pubEditor.findUnique({ where: { id: editorId }, select: { ispyGuru: { select: { id: true, name: true } } } });
    return editor?.ispyGuru ?? null;
  });
}

/** The live registry publication a Publication Setup record is linked to (its name and code are shared), or null. */
export async function registryPublicationIdOf(calendarPublicationId: string): Promise<string | null> {
  return ispyDb(async (tx) => (await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null }, select: { id: true } }))?.id ?? null);
}

// ── The reconcile job ───────────────────────────────────────────────────────────────────────────────────

export type ReconcileCounts = {
  pairs: number;
  registryCodesFilled: number;
  /** Registry publications with no type that took their record's old Tier. */
  typesFilled: number;
  repaired: number;
  issuesRepointed: number;
  nameMismatches: number;
  codeMismatches: number;
  codeClashes: number;
  notOwner: number;
  failed: number;
  editors: number;
  editorsLinked: number;
  guruPublicationsAdded: number;
  /** Recent registry publications of an organization's publisher that got (or were linked to) their Publication Setup record. */
  setupRecordsCreated: number;
  setupRecordsLinked: number;
  /** Recent registry publications that could not get their record (each in `skips`, with its warning kind). */
  setupRecordsSkipped: number;
  /** Registry editor gurus of linked publications made (or matched to) Publication Setup editors, and links made. */
  setupEditorsCreated: number;
  setupEditorsMatched: number;
  setupEditorLinks: number;
  /** Editor gurus of linked publishers looked at, contributor-only gurus skipped, editor gurus left for staff (archived or duplicate editor). */
  setupEditorGurus: number;
  setupContributorGurusSkipped: number;
  setupEditorGurusSkipped: number;
};

/** The reconcile job gives a record only to registry publications made in the last this many days (a safety net for saves). */
const SETUP_RECORD_RECENT_DAYS = 14;
/** The reconcile job brings registry editor gurus into at most this many organizations per run. */
const SETUP_EDITOR_ORGS_MAX = 1000;

export type ReconcileResult = ReconcileCounts & {
  names: { calendarPublicationId: string; calendarName: string; registryName: string }[];
  skips: { ispyPublicationId: string; name: string; kind: SyncWarningKind }[];
};

/**
 * Records whose Publication Setup → registry push failed (platform audit ispy.publication.setup_push_failed) after their
 * last successful sync (ispy.publication.setup_synced on the platform, or pubsetup.publication.registry_synced on the
 * organization). Only these are pushed by the nightly repair; nothing is decided by updatedAt.
 */
export async function failedPushRecords(tx: IspyTx): Promise<Set<string>> {
  const failures = await tx.platformAuditLog.findMany({ where: { action: "ispy.publication.setup_push_failed", targetType: "calendar_publication" }, select: { targetId: true, createdAt: true } });
  const lastFailure = new Map<string, Date>();
  for (const f of failures) if (f.targetId && (lastFailure.get(f.targetId) ?? new Date(0)) < f.createdAt) lastFailure.set(f.targetId, f.createdAt);
  if (!lastFailure.size) return new Set();
  const ids = [...lastFailure.keys()];
  const since = new Date(Math.min(...[...lastFailure.values()].map((d) => d.getTime())));
  const lastSuccess = new Map<string, Date>();
  const note = (id: string | null | undefined, at: Date) => {
    if (id && lastFailure.has(id) && (lastSuccess.get(id) ?? new Date(0)) < at) lastSuccess.set(id, at);
  };
  for (const s of await tx.auditLog.findMany({ where: { action: "pubsetup.publication.registry_synced", targetId: { in: ids }, createdAt: { gte: since } }, select: { targetId: true, createdAt: true, metadata: true } })) {
    // A sync that only warned (a clash, not the owner) is not a success.
    const m = s.metadata as { changed?: Record<string, unknown>; warnings?: string[] } | null;
    if (!m?.warnings?.length) note(s.targetId, s.createdAt);
  }
  for (const s of await tx.platformAuditLog.findMany({ where: { action: "ispy.publication.setup_synced", createdAt: { gte: since } }, select: { createdAt: true, metadata: true } })) {
    note((s.metadata as { calendarPublicationId?: string } | null)?.calendarPublicationId, s.createdAt);
  }
  return new Set(ids.filter((id) => !lastSuccess.has(id) || lastSuccess.get(id)! < lastFailure.get(id)!));
}

/**
 * Job ispy.sync-publication-setup: registry publications of an organization's publisher made in the last 14 days with
 * no Publication Setup record get one (ensureSetupRecord); every linked pair fills its missing values (a registry publication with no code
 * takes the record's; one with no type takes its record's old Tier when that names a type); a record whose Publication Setup push failed (and has not synced
 * since) and whose name or code differs is pushed to the registry; other name differences are listed, never
 * overwritten. Every editor guru of an organization's linked publisher becomes a Setup editor there (setup-editors.ts). Every
 * editor without a guru is resolved and linked to its publications' registry records. Idempotent:
 * a second run changes nothing. Audited on the platform with the counts (the name list is returned, not stored).
 */
export async function reconcilePublicationSetup(input: { actorId?: string | null } = {}): Promise<ReconcileResult> {
  const actorId = input.actorId ?? null;
  const result: ReconcileResult = {
    pairs: 0,
    registryCodesFilled: 0,
    typesFilled: 0,
    repaired: 0,
    issuesRepointed: 0,
    nameMismatches: 0,
    codeMismatches: 0,
    codeClashes: 0,
    notOwner: 0,
    failed: 0,
    editors: 0,
    editorsLinked: 0,
    guruPublicationsAdded: 0,
    setupRecordsCreated: 0,
    setupRecordsLinked: 0,
    setupRecordsSkipped: 0,
    setupEditorsCreated: 0,
    setupEditorsMatched: 0,
    setupEditorLinks: 0,
    setupEditorGurus: 0,
    setupContributorGurusSkipped: 0,
    setupEditorGurusSkipped: 0,
    names: [],
    skips: [],
  };
  // Recent publications of an organization's publisher with no Publication Setup record (a save whose follow-up failed,
  // or rows made another way) get one. Only recent ones, so an old publication left out on purpose is not given one.
  const since = new Date(Date.now() - SETUP_RECORD_RECENT_DAYS * 86_400_000);
  const unrecorded = await ispyDb(async (tx) =>
    (
      await tx.ispyPublication.findMany({
        where: { deletedAt: null, linkedCalendarPublicationId: null, createdAt: { gte: since }, publisher: { deletedAt: null, linkedOrganizationId: { not: null } } },
        select: { id: true, name: true },
        orderBy: { id: "asc" },
        take: 500,
      })
    ),
  );
  for (const { id, name } of unrecorded) {
    const made = await ensureSetupRecord(id, actorId, "reconcile");
    if (made.action === "created") result.setupRecordsCreated++;
    else if (made.action === "linked") result.setupRecordsLinked++;
    else if (made.action === "skipped") {
      result.setupRecordsSkipped++;
      result.skips.push({ ispyPublicationId: id, name, kind: made.warning.kind });
      console.warn("[setup-sync] reconcile skipped setup record", id, made.warning.kind);
      // Nobody sees a notice here: the kind is kept on the platform audit ("failed" is audited by ensureSetupRecord).
      if (made.warning.kind !== "failed") await auditWarnings("ispy_publication", id, [made.warning], actorId, "reconcile");
    }
  }
  const pubIds = await ispyDb(async (tx) => (await tx.ispyPublication.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { not: null } }, select: { id: true }, orderBy: { id: "asc" } })).map((p) => p.id));
  const failedPushes = await ispyDb((tx) => failedPushRecords(tx), { timeout: 60_000 });
  let registryChanged = false;
  for (const id of pubIds) {
    const r = await ispyDb((tx) => syncPair(tx, { ispyPublicationId: id }, "repair", "both", { failedPushes }), { timeout: 60_000 }).catch((error: unknown) => {
      console.error("[setup-sync] reconcile pair failed", id, error);
      result.failed++;
      return null;
    });
    if (!r) continue;
    result.pairs++;
    if (r.repaired) result.repaired++;
    else if (r.registry.code) result.registryCodesFilled++;
    if (Object.keys(r.registry).length) registryChanged = true;
    if (r.registry.funnel) result.typesFilled++;
    result.issuesRepointed += r.issuesRepointed;
    if (r.nameMismatch) {
      result.nameMismatches++;
      result.names.push({ calendarPublicationId: r.calendarPublicationId, ...r.nameMismatch });
    }
    for (const w of r.warnings) {
      if (w.kind === "code_mismatch") result.codeMismatches++;
      else if (w.kind === "calendar_code_clash" || w.kind === "registry_code_clash" || w.kind === "calendar_code_invalid") result.codeClashes++;
      else if (w.kind === "not_owner") result.notOwner++;
    }
    if (changed(r)) {
      await auditPair(r, actorId, r.repaired ? "reconcile_repair" : "reconcile");
      await refreshSetupSide(r, actorId);
    }
  }
  if (registryChanged) clearRegistryCache();
  // Registry → Publication Setup: every editor guru of an organization's linked publisher is a Setup editor there,
  // linked to the records of the publications it edits (setup-editors.ts; bounded per organization).
  const orgIds = await ispyDb(async (tx) =>
    [
      ...new Set(
        (await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedOrganizationId: { not: null } }, select: { linkedOrganizationId: true }, orderBy: { id: "asc" }, take: SETUP_EDITOR_ORGS_MAX })).map(
          (p) => p.linkedOrganizationId!,
        ),
      ),
    ],
  );
  for (const id of orgIds) {
    const r = await ensureSetupEditorsForOrganization(id, actorId, "reconcile");
    result.setupEditorsCreated += r.created;
    result.setupEditorsMatched += r.matched;
    result.setupEditorLinks += r.linked;
    result.setupEditorGurus += r.editorGurus;
    result.setupContributorGurusSkipped += r.contributors;
    result.setupEditorGurusSkipped += r.skipped.length;
  }
  const editorIds = await ispyDb(async (tx) => (await tx.pubEditor.findMany({ where: { deletedAt: null }, select: { id: true }, orderBy: { id: "asc" } })).map((e) => e.id));
  const index = await ispyDb((tx) => readRegistryIndex(tx), { timeout: 60_000 });
  for (const id of editorIds) {
    const r = await ispyDb((tx) => linkEditorInTx(tx, index, id), { timeout: 60_000 }).catch((error: unknown) => {
      console.error("[setup-sync] reconcile editor failed", id, error);
      return null;
    });
    if (!r) continue;
    result.editors++;
    if (r.linked) result.editorsLinked++;
    result.guruPublicationsAdded += r.guruPublicationsAdded;
    await auditEditorLink(id, r, actorId, "reconcile");
  }
  clearRegistryCache();
  const { names: _names, skips: _skips, ...counts } = result;
  await appendPlatformAudit({ actorId, action: "ispy.publication_setup.reconciled", targetType: "job", targetId: "ispy.sync-publication-setup", metadata: counts });
  return result;
}
