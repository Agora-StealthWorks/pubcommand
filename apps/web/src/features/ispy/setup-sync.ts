import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { clearRegistryCache, loadRegistryIndex, normalizeName, normalizePubCode, readRegistryIndex, registryForOrg, type RegistryIndex } from "../promo-model/registry-links";
import { ispyDb, type IspyTx } from "./db";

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
 *   A registry name that changes keeps the old one as an alias, so promo text naming it still matches.
 * - "fill" (merges, provisioning and the nightly job ispy.sync-publication-setup): only missing values are filled
 *   (a registry publication with no code takes the record's code; a record with no tier takes the funnel). Names that
 *   differ are reported, never overwritten, in either direction.
 *
 * The funnel (front_end | back_end) is written to the record's tier ("Front-end" / "Back-end") only when the tier is
 * empty: the tier is Publication Setup's richer funnel field (Free, Mid-tier, High-ticket...) and pub_type holds a
 * kind of publication (Free newsletter, Alert service), not a funnel position, so neither is overwritten.
 *
 * Editors (pubsetup_editors) link to the registry guru they are (ispy_guru_id), resolved by name or alias among the
 * gurus the organization may see, narrowed by its publishers and linked publications. A guru is never created from
 * editor text; no match (or several) leaves the editor unlinked.
 */

export type SyncMode = "push" | "fill";

/** Publication Setup's code format (modules/pubsetup/fields.ts). */
const SETUP_CODE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;
const NAME_MAX = 120;

const TIER_OF_FUNNEL: Record<string, string> = { front_end: "Front-end", back_end: "Back-end" };
const GURU_ROLES = new Set(["lead", "co-editor", "contributor", "analyst", "guest"]);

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
  /** Set when a name differs and was left alone (fill mode). */
  nameMismatch: { calendarName: string; registryName: string } | null;
  warnings: string[];
};

type Pair = {
  pub: { id: string; name: string; aliases: string[]; code: string | null; funnel: string | null; publisherId: string };
  record: { id: string; organizationId: string; brandId: string; name: string; code: string; tier: string | null };
};

async function readPair(tx: IspyTx, where: { ispyPublicationId?: string; calendarPublicationId?: string }): Promise<Pair | null> {
  const pub = await tx.ispyPublication.findFirst({
    where: { deletedAt: null, ...(where.ispyPublicationId ? { id: where.ispyPublicationId } : { linkedCalendarPublicationId: where.calendarPublicationId }) },
    select: { id: true, name: true, aliases: true, code: true, funnel: true, publisherId: true, linkedCalendarPublicationId: true },
  });
  if (!pub?.linkedCalendarPublicationId) return null;
  const record = await tx.calendarPublication.findUnique({ where: { id: pub.linkedCalendarPublicationId }, select: { id: true, organizationId: true, brandId: true, name: true, code: true, tier: true } });
  return record ? { pub, record } : null;
}

/** Issues point at a publication by code: keep them attached when the code changes (as a Publication Setup save does). */
export async function repointIssues(tx: IspyTx, brandId: string, from: string, to: string): Promise<number> {
  if (from === to) return 0;
  return (await tx.calendarIssue.updateMany({ where: { brandId, publicationCode: from }, data: { publicationCode: to } })).count;
}

function aliasesWith(aliases: string[], oldName: string, newName: string): string[] {
  if (normalizeName(oldName) === normalizeName(newName) || aliases.some((a) => normalizeName(a) === normalizeName(oldName))) return aliases;
  return [...aliases, oldName];
}

/**
 * One linked pair, inside an iSpy transaction. `from` is the side a person saved (push) or "both" (fill: fill missing
 * values on both sides). Returns null when the publication is not linked to a live record.
 */
export async function syncPair(tx: IspyTx, where: { ispyPublicationId?: string; calendarPublicationId?: string }, mode: SyncMode, from: "registry" | "setup" | "both"): Promise<PairSync | null> {
  const pair = await readPair(tx, where);
  if (!pair) return null;
  const { pub, record } = pair;
  const out: PairSync = { organizationId: record.organizationId, brandId: record.brandId, calendarPublicationId: record.id, ispyPublicationId: pub.id, setup: {}, registry: {}, issuesRepointed: 0, nameMismatch: null, warnings: [] };
  const setupData: { name?: string; code?: string; tier?: string } = {};
  const registryData: { name?: string; aliases?: string[]; code?: string } = {};

  // Name.
  const registryName = pub.name.trim();
  const setupName = record.name.trim();
  if (registryName !== setupName) {
    if (mode === "push" && from === "registry" && registryName) setupData.name = registryName.slice(0, NAME_MAX);
    else if (mode === "push" && from === "setup" && setupName) {
      registryData.name = setupName.slice(0, 200);
      registryData.aliases = aliasesWith(pub.aliases, pub.name, setupName);
    } else out.nameMismatch = { calendarName: record.name, registryName: pub.name };
  }

  // Code.
  const registryCode = pub.code ? normalizePubCode(pub.code) : null;
  const setupCodeAsRegistry = normalizePubCode(record.code) || null;
  if (from !== "setup" && mode === "push" && registryCode && registryCode !== setupCodeAsRegistry) {
    // The registry's code becomes the record's, unless it does not fit Publication Setup or another record has it.
    const clash = await tx.calendarPublication.findFirst({ where: { brandId: record.brandId, code: registryCode, id: { not: record.id } }, select: { name: true } });
    if (!SETUP_CODE.test(registryCode)) out.warnings.push(`Code ${registryCode} does not fit Publication Setup, so ${record.name} keeps ${record.code}.`);
    else if (clash) out.warnings.push(`Code ${registryCode} is already used by ${clash.name} in Publication Setup, so ${record.name} keeps ${record.code}.`);
    else setupData.code = registryCode;
  }
  const pushSetupCode = from === "setup" && mode === "push" && setupCodeAsRegistry && setupCodeAsRegistry !== registryCode;
  const fillRegistryCode = !registryCode && setupCodeAsRegistry;
  if (pushSetupCode || fillRegistryCode) {
    const clash = await tx.ispyPublication.findFirst({ where: { publisherId: pub.publisherId, code: setupCodeAsRegistry, deletedAt: null, id: { not: pub.id } }, select: { name: true } });
    if (clash) out.warnings.push(`${clash.name} already has the pub code ${setupCodeAsRegistry} in Publications, so ${pub.name} keeps ${registryCode ?? "no code"} there.`);
    else registryData.code = setupCodeAsRegistry!;
  } else if (mode === "fill" && registryCode && setupCodeAsRegistry && registryCode !== setupCodeAsRegistry) {
    out.warnings.push(`${record.name} has code ${record.code} in Publication Setup and ${registryCode} in Publications.`);
  }

  // Funnel → tier, only into an empty tier.
  if (pub.funnel && TIER_OF_FUNNEL[pub.funnel] && !(record.tier ?? "").trim()) setupData.tier = TIER_OF_FUNNEL[pub.funnel];

  if (Object.keys(setupData).length) {
    await tx.calendarPublication.update({ where: { id: record.id }, data: setupData });
    if (setupData.code) out.issuesRepointed = await repointIssues(tx, record.brandId, record.code, setupData.code);
    if (setupData.name) out.setup.name = [record.name, setupData.name];
    if (setupData.code) out.setup.code = [record.code, setupData.code];
    if (setupData.tier) out.setup.tier = [record.tier, setupData.tier];
  }
  if (Object.keys(registryData).length) {
    await tx.ispyPublication.update({ where: { id: pub.id }, data: registryData });
    if (registryData.name) out.registry.name = [pub.name, registryData.name];
    if (registryData.code) out.registry.code = [pub.code, registryData.code];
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
      metadata: { reason, registryPublicationId: r.ispyPublicationId, changed: r.setup, issuesRepointed: r.issuesRepointed, warnings: r.warnings },
    }).catch((error: unknown) => console.error("[setup-sync] org audit failed", error));
  }
  if (Object.keys(r.registry).length) {
    await appendPlatformAudit({ actorId, action: "ispy.publication.setup_synced", targetType: "ispy_publication", targetId: r.ispyPublicationId, metadata: { reason, calendarPublicationId: r.calendarPublicationId, changed: r.registry } }).catch(
      (error: unknown) => console.error("[setup-sync] platform audit failed", error),
    );
  }
}

/** Console → Publications saved a registry publication: its record takes the name, code and (empty) tier. */
export async function pushRegistryToSetup(ispyPublicationId: string, actorId: string | null, mode: SyncMode = "push"): Promise<PairSync | null> {
  const r = await ispyDb((tx) => syncPair(tx, { ispyPublicationId }, mode, mode === "push" ? "registry" : "both"), { timeout: 60_000 });
  if (!r) return null;
  if (Object.keys(r.registry).length) clearRegistryCache();
  await auditPair(r, actorId, mode === "push" ? "registry_saved" : "registry_linked");
  return r;
}

/** Publication Setup saved a record: its registry publication takes the name and code (create: fill only). */
export async function pushSetupToRegistry(calendarPublicationId: string, actorId: string | null, mode: SyncMode = "push"): Promise<PairSync | null> {
  try {
    const r = await ispyDb((tx) => syncPair(tx, { calendarPublicationId }, mode, mode === "push" ? "setup" : "both"), { timeout: 60_000 });
    if (!r) return null;
    if (Object.keys(r.registry).length) clearRegistryCache();
    for (const w of r.warnings) console.warn("[setup-sync]", w);
    await auditPair(r, actorId, mode === "push" ? "setup_saved" : "setup_created");
    return r;
  } catch (error) {
    console.error("[setup-sync] push to registry failed", calendarPublicationId, error);
    return null;
  }
}

// ── Editors → registry gurus ──────────────────────────────────────────────────────────────────────────────

export type EditorLink = { guruId: string | null; linked: boolean; guruPublicationsAdded: number };

/** The registry guru an editor's name names, among what the organization may see; null when none or several. */
export function matchEditorGuru(index: RegistryIndex, name: string, context: { publisherIds: readonly string[]; publicationIds: readonly string[] }): string | null {
  const key = normalizeName(name);
  if (!key) return null;
  const pubs = new Set(context.publicationIds);
  const publishers = new Set(context.publisherIds);
  const mine = (g: RegistryIndex["gurus"][number]) =>
    g.publicationIds.some((id) => pubs.has(id)) || (g.publisherId !== null && publishers.has(g.publisherId)) || g.secondaryPublisherIds.some((id) => publishers.has(id));
  let pool = index.gurus.filter((g) => [g.name, ...g.aliases].some((n) => normalizeName(n) === key));
  if (pool.length > 1) {
    const onPubs = pool.filter((g) => g.publicationIds.some((id) => pubs.has(id)));
    if (onPubs.length) pool = onPubs;
  }
  if (pool.length > 1) {
    const ours = pool.filter(mine);
    if (ours.length) pool = ours;
  }
  if (pool.length !== 1) return null;
  const guru = pool[0]!;
  // One guru by that name: only when it is not tied to someone else's publisher (a namesake at a competitor).
  const owners = [guru.publisherId, ...guru.secondaryPublisherIds].filter(Boolean);
  return owners.length === 0 || mine(guru) ? guru.id : null;
}

/**
 * Inside an iSpy transaction: resolve the editor's guru when it has none (never overwrites one), then make sure the
 * guru is linked (ispy_guru_publications) to the registry publication of every linked record the editor writes for.
 */
export async function linkEditorInTx(tx: IspyTx, index: RegistryIndex, editorId: string): Promise<EditorLink & { organizationId: string } | null> {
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
  if (guruId && registryPubs.length) {
    const roleOf = new Map(editor.publicationLinks.map((l) => [l.publicationId, l.role]));
    const made = await tx.ispyGuruPublication.createMany({
      data: registryPubs.map((p) => {
        const role = roleOf.get(p.linkedCalendarPublicationId!) ?? "lead";
        return { guruId: guruId!, publicationId: p.id, role: GURU_ROLES.has(role) ? role : "lead" };
      }),
      skipDuplicates: true,
    });
    guruPublicationsAdded = made.count;
  }
  return { organizationId: editor.organizationId, guruId, linked, guruPublicationsAdded };
}

/** After an editor is saved or linked to a publication. Audited on the organization when anything changed. Never throws. */
export async function linkEditorToGuru(editorId: string, actorId: string | null): Promise<EditorLink | null> {
  try {
    const index = await loadRegistryIndex();
    const r = await ispyDb((tx) => linkEditorInTx(tx, index, editorId), { timeout: 60_000 });
    if (!r) return null;
    if (r.linked || r.guruPublicationsAdded) {
      clearRegistryCache();
      await appendOrgAudit(r.organizationId, { actorId, action: "pubsetup.editor.guru_linked", targetType: "pubsetup_editor", targetId: editorId, metadata: { guruId: r.guruId, newLink: r.linked, guruPublicationsAdded: r.guruPublicationsAdded } });
    }
    return { guruId: r.guruId, linked: r.linked, guruPublicationsAdded: r.guruPublicationsAdded };
  } catch (error) {
    console.error("[setup-sync] editor guru link failed", editorId, error);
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
  tiersFilled: number;
  issuesRepointed: number;
  nameMismatches: number;
  codeMismatches: number;
  codeClashes: number;
  editors: number;
  editorsLinked: number;
  guruPublicationsAdded: number;
};

export type ReconcileResult = ReconcileCounts & { names: { calendarPublicationId: string; calendarName: string; registryName: string }[] };

/**
 * Job ispy.sync-publication-setup: every linked pair fills its missing values (a registry publication with no code
 * takes the record's; an empty tier takes the funnel), names that differ are listed (never overwritten), and every
 * editor without a guru is resolved and linked to its publications' registry records. Idempotent: a second run
 * changes nothing. Audited on the platform with the counts (the name list is returned, not stored).
 */
export async function reconcilePublicationSetup(input: { actorId?: string | null } = {}): Promise<ReconcileResult> {
  const actorId = input.actorId ?? null;
  const result: ReconcileResult = { pairs: 0, registryCodesFilled: 0, tiersFilled: 0, issuesRepointed: 0, nameMismatches: 0, codeMismatches: 0, codeClashes: 0, editors: 0, editorsLinked: 0, guruPublicationsAdded: 0, names: [] };
  const pubIds = await ispyDb(async (tx) => (await tx.ispyPublication.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { not: null } }, select: { id: true }, orderBy: { id: "asc" } })).map((p) => p.id));
  for (const id of pubIds) {
    const r = await ispyDb((tx) => syncPair(tx, { ispyPublicationId: id }, "fill", "both"), { timeout: 60_000 }).catch((error: unknown) => {
      console.error("[setup-sync] reconcile pair failed", id, error);
      return null;
    });
    if (!r) continue;
    result.pairs++;
    if (r.registry.code) result.registryCodesFilled++;
    if (r.setup.tier) result.tiersFilled++;
    result.issuesRepointed += r.issuesRepointed;
    if (r.nameMismatch) {
      result.nameMismatches++;
      result.names.push({ calendarPublicationId: r.calendarPublicationId, ...r.nameMismatch });
    }
    result.codeMismatches += r.warnings.filter((w) => w.includes(" in Publication Setup and ")).length;
    result.codeClashes += r.warnings.filter((w) => w.includes("already")).length;
    if (changed(r)) await auditPair(r, actorId, "reconcile");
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
    if (r.linked || r.guruPublicationsAdded) {
      await appendOrgAudit(r.organizationId, { actorId, action: "pubsetup.editor.guru_linked", targetType: "pubsetup_editor", targetId: id, metadata: { guruId: r.guruId, newLink: r.linked, guruPublicationsAdded: r.guruPublicationsAdded, reason: "reconcile" } }).catch(() => undefined);
    }
  }
  clearRegistryCache();
  const { names: _names, ...counts } = result;
  await appendPlatformAudit({ actorId, action: "ispy.publication_setup.reconciled", targetType: "job", targetId: "ispy.sync-publication-setup", metadata: counts });
  return result;
}
