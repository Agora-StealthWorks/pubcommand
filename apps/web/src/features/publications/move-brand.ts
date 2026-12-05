import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { aliasesToAdd } from "../ispy/merge";
import { clearRegistryCache, recheckReviewsNamed } from "../promo-model/registry-links";
import { saveRegistryPublication } from "../ispy/registry-save";
import { scheduleRecordNotes } from "./brain-notes";
import { moveSetupRecordToBrand, repointMasterNotes } from "./setup-record-move";
import { orgBrandLeftovers } from "./one-brand";
import { foldRestrictions } from "../calendar/restriction-moves";
import type { IspyTx } from "../ispy/db";
import { normalizeName } from "../promo-model/registry-core";

/**
 * "Move publications to another brand" on a brand's page (console → Publications → a brand): every live publication of
 * the brand moves to the brand picked, which may be under another publisher of the same feed. Each publication goes
 * through saveRegistryPublication (the one publication save), so its lists, mail, inboxes, rules and promos follow it to
 * the new publisher, its Publication Setup record stays linked and everything is audited as a normal edit
 * (`ispy.publication.updated`, via "move_brand").
 *
 * A publication whose Publication Setup record belongs to another PubCommand brand moves with its record: the record
 * (and its issues, send-stat mappings, calendar promos, testimonials, Track Record service) moves to the target's
 * PubCommand brand when it is in the same organization (setup-record-move.ts). An unlinked target is first linked to
 * the record's organization's brand of the same name, when exactly one free one matches. Otherwise (another
 * organization, no PubCommand brand, a clashing pub code) it is skipped and named. The brand itself stays (empty when everything moved): remove it or keep it.
 * One platform audit on the source brand: `ispy.brand.publications_moved` { into, moved, skipped }.
 * The caller checks platform.ispy.manage.
 */

export type MoveBrandResult = { ok: true; into: string; moved: string[]; skipped: { name: string; reason: string }[] } | { ok: false; error: string };

export async function moveBrandPublications(fromId: string, intoId: string, actorId: string): Promise<MoveBrandResult> {
  if (fromId === intoId) return { ok: false, error: "Pick a different brand to move them to." };
  const [from, into] = await ispyDb((tx) =>
    Promise.all(
      [fromId, intoId].map((id) =>
        tx.ispyBrand.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true, publisherId: true, linkedBrandId: true, publisher: { select: { name: true, feed: true, deletedAt: true, linkedOrganizationId: true } } } }),
      ),
    ),
  );
  if (!from) return { ok: false, error: "That brand no longer exists." };
  if (!into || into.publisher.deletedAt) return { ok: false, error: "The brand you picked no longer exists." };
  if (from.publisher.feed !== into.publisher.feed) return { ok: false, error: "Brands of different feeds can't share publications." };

  const pubs = await ispyDb((tx) =>
    tx.ispyPublication.findMany({ where: { brandId: fromId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, aliases: true, code: true, linkedCalendarPublicationId: true } }),
  );
  const records = await ispyDb((tx) =>
    tx.calendarPublication.findMany({
      where: { id: { in: pubs.map((p) => p.linkedCalendarPublicationId).filter((v): v is string => Boolean(v)) } },
      select: { id: true, brandId: true, organizationId: true },
    }),
  );
  const brandNames = new Map((await ispyDb((tx) => tx.brand.findMany({ where: { id: { in: [...new Set(records.map((r) => r.brandId))] } }, select: { id: true, name: true } }))).map((b) => [b.id, b.name]));
  const recordOf = new Map(records.map((r) => [r.id, r]));

  // The target's PubCommand brand (and its organization): a publication without a record takes that link with it; one
  // whose Setup record is in another PubCommand brand of that organization moves with its record.
  let intoLinked = into.linkedBrandId;
  const pcBrand = async (id: string) => ispyDb((tx) => tx.brand.findUnique({ where: { id }, select: { id: true, organizationId: true } }));
  // An unlinked target with a record to follow: the record's organization's brand of the same name (or alias) links it.
  if (!intoLinked && records.length) {
    const names = new Set([into.name, ...(await ispyDb((tx) => tx.ispyBrand.findUnique({ where: { id: into.id }, select: { aliases: true } })))!.aliases].map(normalizeName));
    const orgIds = [...new Set(records.map((r) => r.organizationId))];
    const candidates = await ispyDb((tx) => tx.brand.findMany({ where: { organizationId: { in: orgIds } }, select: { id: true, name: true } }));
    const match = candidates.filter((b) => names.has(normalizeName(b.name)));
    const free = match.length === 1 && !(await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { linkedBrandId: match[0]!.id, deletedAt: null }, select: { id: true } })));
    if (free) {
      await ispyDb((tx) => tx.ispyBrand.update({ where: { id: into.id }, data: { linkedBrandId: match[0]!.id } }));
      intoLinked = match[0]!.id;
    }
  }
  const intoOrg = intoLinked ? (await pcBrand(intoLinked))?.organizationId ?? null : null;

  const moved: string[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const p of pubs) {
    const record = p.linkedCalendarPublicationId ? recordOf.get(p.linkedCalendarPublicationId) : undefined;
    if (record && record.brandId !== intoLinked) {
      if (!intoLinked) {
        skipped.push({ name: p.name, reason: `its Publication Setup record is in the PubCommand brand ${brandNames.get(record.brandId) ?? "another brand"}, and ${into.name} is not linked to a PubCommand brand (pick one under Edit brand on ${into.name}, then move again)` });
        continue;
      }
      const movedRecord = await ispyDb((tx) => moveSetupRecordToBrand(tx, record.id, intoLinked!, actorId), { timeout: 120_000 }).catch((error: unknown) => {
        console.error("[publications] move setup record failed", record.id, error);
        return { ok: false as const, error: "its Publication Setup record could not be moved" };
      });
      if (!movedRecord.ok) {
        skipped.push({ name: p.name, reason: movedRecord.error });
        continue;
      }
      if (movedRecord.organizationId && movedRecord.sourceRefs) await repointMasterNotes(movedRecord.organizationId, intoLinked, movedRecord.sourceRefs).catch((error: unknown) => console.error("[publications] master note repoint failed", error));
      record.brandId = intoLinked;
    }
    try {
      const result = await saveRegistryPublication(
        // Its code is passed so the pub-code check runs against the new publisher (a clash is refused, not a crash).
        { id: p.id, name: p.name, recordId: record ? record.id : null, publisherId: into.publisherId, brandId: into.id, aliases: p.aliases, code: p.code, via: "move_brand" },
        actorId,
      );
      if (!result.ok) {
        skipped.push({ name: p.name, reason: result.error });
        continue;
      }
      const after = await ispyDb(async (tx) => {
        if (!record && intoLinked) await tx.ispyPublication.update({ where: { id: p.id }, data: { linkedBrandId: intoLinked, linkedOrganizationId: intoOrg } });
        return tx.ispyPublication.findUnique({ where: { id: p.id }, select: { brandId: true } });
      });
      if (after?.brandId === into.id) moved.push(p.name);
      else skipped.push({ name: p.name, reason: "it was saved but its Publication Setup record put it under another brand; check it" });
    } catch (error) {
      console.error("[publications] move brand publication failed", p.id, error);
      skipped.push({ name: p.name, reason: "it could not be saved; try again" });
    }
  }

  await appendPlatformAudit({ actorId, action: "ispy.brand.publications_moved", targetType: "ispy_brand", targetId: fromId, metadata: { into: intoId, moved: moved.length, skipped: skipped.length } });
  scheduleRecordNotes("ispy_brand", fromId);
  scheduleRecordNotes("ispy_brand", intoId);
  return { ok: true, into: into.name, moved, skipped };
}

export function moveBrandNotice(r: Extract<MoveBrandResult, { ok: true }>): string {
  const n = (k: number) => `${k} publication${k === 1 ? "" : "s"}`;
  const parts = [r.moved.length ? `Moved ${n(r.moved.length)} to ${r.into}.` : `Nothing moved to ${r.into}.`];
  if (r.skipped.length) parts.push(`Not moved: ${r.skipped.map((s) => `${s.name} (${s.reason})`).join("; ")}.`);
  return parts.join(" ");
}

/** The brands a brand's publications can move to: every other live brand of a live publisher in the same feed, by publisher then name. */
export async function loadMoveTargets(fromId: string): Promise<{ id: string; label: string }[]> {
  return ispyDb(async (tx) => {
    const from = await tx.ispyBrand.findUnique({ where: { id: fromId }, select: { publisher: { select: { feed: true } } } });
    if (!from) return [];
    const rows = await tx.ispyBrand.findMany({
      where: { deletedAt: null, NOT: { id: fromId }, publisher: { deletedAt: null, feed: from.publisher.feed } },
      select: { id: true, name: true, publisher: { select: { name: true } } },
    });
    return rows
      .map((b) => ({ id: b.id, label: `${b.name} (${b.publisher.name})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
}

export type FoldBrandResult = { ok: true; into: string; aliasesAdded: string[] } | { ok: false; error: string };

/**
 * "Fold into …" for a brand with no publications left (after a move): the brand is removed (soft delete, never erased)
 * and its name and aliases become aliases of the brand picked, so text that still names it (sales sheets, promo fields,
 * the Brain) resolves to that one record. Reporting's affiliate (features/reporting/queries.ts SALES), the registry
 * cache and unlinked promo fields that name it follow at once; the Brain note of the removed brand is withdrawn and the
 * kept brand's note rewritten. A brand of an organization folds together with its organization brand (foldOrgBrand:
 * one brand record), refused, with nothing changed, while that organization brand still has its own data. Audited `ispy.brand.merged` { into, intoName, fromName, aliasesAdded, via: "fold" }, like Merge. It is
 * mergeBrandInto (features/ispy/merge.ts) for an empty brand, allowed across publishers since nothing live moves.
 */
export async function foldEmptyBrand(fromId: string, intoId: string, actorId: string): Promise<FoldBrandResult> {
  if (fromId === intoId) return { ok: false, error: "Pick a different brand to fold it into." };
  const done = await ispyDb(async (tx) => {
    const [from, into] = await Promise.all(
      [fromId, intoId].map((id) => tx.ispyBrand.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true, aliases: true, linkedBrandId: true, publisherId: true, publisher: { select: { feed: true, deletedAt: true } } } })),
    );
    if (!from) return { ok: false as const, error: "That brand no longer exists." };
    if (!into || into.publisher.deletedAt) return { ok: false as const, error: "The brand you picked no longer exists." };
    if (from.publisher.feed !== into.publisher.feed) return { ok: false as const, error: "Brands of different feeds can't be folded together." };
    const left = await tx.ispyPublication.count({ where: { brandId: fromId, deletedAt: null } });
    if (left) return { ok: false as const, error: `${from.name} still has ${left} publication${left === 1 ? "" : "s"}. Move them first.` };
    // One brand record: a brand of an organization folds with its organization brand (foldOrgBrand), never half.
    let orgFold: Awaited<ReturnType<typeof foldOrgBrand>> | null = null;
    if (from.linkedBrandId) {
      // Throws FoldRefused (rolls the whole fold back) when the organization brand can't go.
      orgFold = await foldOrgBrand(tx, from.linkedBrandId, into.linkedBrandId, from.name, into.name, actorId);
    }
    const added = aliasesToAdd(into, from);
    await tx.ispyBrand.update({ where: { id: fromId }, data: { deletedAt: new Date() } });
    await tx.ispyBrand.update({ where: { id: intoId }, data: { aliases: [...into.aliases, ...added] } });
    // Removed publications that still point at it: they follow under the same publisher (as Merge does); under another
    // publisher they lose the brand (as Remove does), so a restored one never has another publisher's brand.
    await tx.ispyPublication.updateMany({ where: { brandId: fromId }, data: { brandId: into.publisherId === from.publisherId ? intoId : null } });
    return { ok: true as const, into: into.name, from: from.name, aliasesAdded: added, names: [from.name, ...from.aliases], orgFold, intoBrand: into.linkedBrandId, removedBrandId: from.linkedBrandId };
  }, { timeout: 120_000 }).catch((error: unknown) => {
    if (error instanceof FoldRefused) return { ok: false as const, error: error.message };
    throw error;
  });
  if (!done.ok) return done;
  if (done.orgFold) await appendOrgAudit(done.orgFold.organizationId, { actorId, action: "brand.deleted", targetType: "brand", targetId: done.removedBrandId ?? fromId, metadata: { name: done.orgFold.removedName, via: "fold", into: done.intoBrand, restrictionsMerged: done.orgFold.restrictions.merged, restrictionsMoved: done.orgFold.restrictions.moved, restrictionsRevived: done.orgFold.restrictions.revived } });
  if (done.orgFold && done.intoBrand) await repointMasterNotes(done.orgFold.organizationId, done.intoBrand, done.orgFold.sourceRefs).catch((error: unknown) => console.error("[publications] master note repoint failed", error));
  await appendPlatformAudit({ actorId, action: "ispy.brand.merged", targetType: "ispy_brand", targetId: fromId, metadata: { into: intoId, intoName: done.into, fromName: done.from, aliasesAdded: done.aliasesAdded, via: "fold" } });
  clearRegistryCache();
  scheduleRecordNotes("ispy_brand", fromId);
  scheduleRecordNotes("ispy_brand", intoId);
  recheckReviewsNamed(done.names, actorId, "brand_fold");
  return { ok: true, into: done.into, aliasesAdded: done.aliasesAdded };
}

/**
 * Tables the fold moves to the kept brand itself, so they never count as leftovers: content restrictions merge by name
 * onto the kept brand's list or move there (features/calendar/restriction-moves.ts foldRestrictions), keeping every
 * item's restrictions.
 */
const FOLD_FOLLOWERS = new Set(["calendar_content_restrictions"]);

/** Rows that move with a Publication Setup record (setup-record-move.ts), so they never block a fold up front. */
const SETUP_FOLLOWERS = new Set(["calendar_issues", "calendar_list_mappings", "calendar_promos", "testimonials", "testimonial_capture_links", "track_record_services"]);

/** Table names → words people know, for the "still has" message of a fold. */
const TABLE_WORDS: Record<string, string> = {
  forms: "forms", funnels: "funnels", web_sites: "websites", text_sites: "Mini-Blogs", charts: "charts", chart_projects: "chart projects",
  promos: "promos", calendar_promos: "calendar promos", calendar_events: "calendar events", testimonials: "testimonials",
  track_calls: "Track Record calls", track_portfolios: "Track Record portfolios", support_records: "Support articles", intel_videos: "Intel videos",
  intel_emails: "Intel emails", research_projects: "research projects", custom_domains: "custom domains", memberships: "members limited to it", roles: "roles limited to it",
  copy_platforms: "sent copy platforms (promo projects)",
};

/**
 * Copy tools rows that move with a folded brand (same organization, so nothing private is exposed and no one's work is
 * lost): every big idea, and every copy platform not yet sent (no promo project). A sent platform belongs to its promo
 * project, which is one-to-one with its promo (its brand follows the promo's); promos block a fold, so those stay put
 * and are named. Promo drafts belong to their project (no brand of their own).
 */
async function looseCopyPlatforms(tx: IspyTx, brandId: string): Promise<number> {
  return tx.copyPlatform.count({ where: { brandId, projectId: null } });
}
function withoutCopyFollowers(left: { table: string; rows: number }[], loosePlatforms: number): { table: string; rows: number }[] {
  return left.flatMap((l) => {
    if (l.table === "copy_ideas") return [];
    if (l.table === "copy_platforms") return l.rows > loosePlatforms ? [{ table: l.table, rows: l.rows - loosePlatforms }] : [];
    return [l];
  });
}

/**
 * The organization side of folding a brand of an organization into another brand of the same organization: its
 * Publication Setup records (archived ones too) move with their issues and the rest (setup-record-move.ts); its Brain
 * notes, editors and Master Brain copies move; then, when nothing else is left (orgBrandLeftovers: forms, websites,
 * promos, members limited to it…), the organization brand is removed (its set-up rows go with it, as Settings → Brands
 * → Remove does). Refused, with what is left, otherwise. The caller audits `brand.deleted` (via fold) on the organization.
 */
class FoldRefused extends Error {}

async function foldOrgBrand(
  tx: IspyTx,
  fromBrandId: string,
  intoBrandId: string | null,
  fromName: string,
  intoName: string,
  actorId: string,
): Promise<{ organizationId: string; removedName: string; sourceRefs: string[]; restrictions: Awaited<ReturnType<typeof foldRestrictions>> }> {
  const refuse = (error: string): never => {
    throw new FoldRefused(error);
  };
  if (!intoBrandId) return refuse(`${fromName} is a brand of a PubCommand organization, and ${intoName} is not. Link ${intoName} to that organization's brand first (Edit brand).`);
  const [fromBrand, intoBrand] = await Promise.all([fromBrandId, intoBrandId].map((id) => tx.brand.findUnique({ where: { id }, select: { id: true, organizationId: true, name: true } })));
  if (!fromBrand) return refuse(`${fromName}'s organization brand no longer exists.`);
  if (!intoBrand) return refuse(`${intoName}'s organization brand no longer exists.`);
  if (fromBrand.organizationId !== intoBrand.organizationId) return refuse(`${fromName} and ${intoName} are brands of different organizations.`);
  // What would be left once Setup records, notes and editors move: refused before anything moves.
  const leftBefore = withoutCopyFollowers(
    (await orgBrandLeftovers(tx, fromBrandId)).filter((l) => l.table !== "calendar_publications" && !SETUP_FOLLOWERS.has(l.table) && !FOLD_FOLLOWERS.has(l.table)),
    await looseCopyPlatforms(tx, fromBrandId),
  );
  const [members, roles] = await Promise.all([tx.membership.count({ where: { brandId: fromBrandId } }), tx.role.count({ where: { brandId: fromBrandId } })]);
  const blocking = [...leftBefore.map((l) => ({ what: TABLE_WORDS[l.table] ?? l.table.replace(/_/g, " "), n: l.rows })), ...(members ? [{ what: "members limited to it", n: members }] : []), ...(roles ? [{ what: "roles limited to it", n: roles }] : [])];
  if (blocking.length) return refuse(`${fromName} still has ${blocking.map((r) => `${r.n} ${r.what}`).join(", ")} in its organization. Move or remove them there first.`);
  for (const rec of await tx.calendarPublication.findMany({ where: { brandId: fromBrandId }, select: { id: true } })) {
    const moved = await moveSetupRecordToBrand(tx, rec.id, intoBrandId, actorId);
    if (!moved.ok) return refuse(`${fromName} still has a Publication Setup publication that can't move: ${moved.error}.`);
  }
  // Brain notes, editors and Master Brain copies move to the kept brand.
  const notes = await tx.knowledgePage.findMany({ where: { brandId: fromBrandId }, select: { sourceRef: true } });
  await tx.knowledgePage.updateMany({ where: { brandId: fromBrandId }, data: { brandId: intoBrandId } });
  for (const e of await tx.pubEditor.findMany({ where: { brandId: fromBrandId }, select: { id: true, slug: true } })) {
    let slug = e.slug;
    for (let n = 2; await tx.pubEditor.findFirst({ where: { brandId: intoBrandId, slug }, select: { id: true } }); n += 1) slug = `${e.slug}-${n}`;
    await tx.pubEditor.update({ where: { id: e.id }, data: { brandId: intoBrandId, slug } });
  }
  await tx.mainBrainNote.updateMany({ where: { originBrandId: fromBrandId }, data: { originBrandId: intoBrandId } });
  // Big ideas and unsent copy platforms move to the kept brand (withoutCopyFollowers); never deleted with the brand.
  await tx.copyIdea.updateMany({ where: { brandId: fromBrandId }, data: { brandId: intoBrandId } });
  await tx.copyPlatform.updateMany({ where: { brandId: fromBrandId, projectId: null }, data: { brandId: intoBrandId } });
  // Content restrictions: merged by name onto the kept brand's list, or moved there (items keep theirs).
  const restrictions = await foldRestrictions(tx, fromBrandId, intoBrandId);
  const left = (await orgBrandLeftovers(tx, fromBrandId)).filter((l) => !FOLD_FOLLOWERS.has(l.table));
  const rows = left.map((l) => ({ what: TABLE_WORDS[l.table] ?? l.table.replace(/_/g, " "), n: l.rows }));
  if (rows.length) return refuse(`${fromName} still has ${rows.map((r) => `${r.n} ${r.what}`).join(", ")} in its organization. Move or remove them there first.`);
  // Columns that name the brand without a foreign key follow the kept brand.
  await tx.ispyPublisher.updateMany({ where: { linkedBrandId: fromBrandId }, data: { linkedBrandId: intoBrandId } });
  await tx.intelEmail.updateMany({ where: { assignedBrandId: fromBrandId }, data: { assignedBrandId: intoBrandId } });
  await tx.intelVideo.updateMany({ where: { assignedBrandId: fromBrandId }, data: { assignedBrandId: intoBrandId } });
  await tx.exclusion.deleteMany({ where: { brandId: fromBrandId } });
  await tx.brand.delete({ where: { id: fromBrandId } });
  await tx.ispyPublication.updateMany({ where: { linkedBrandId: fromBrandId }, data: { linkedBrandId: intoBrandId } });
  await tx.ispyBrand.updateMany({ where: { linkedBrandId: fromBrandId }, data: { linkedBrandId: null } });
  return { organizationId: fromBrand.organizationId, removedName: fromBrand.name, sourceRefs: notes.map((n) => n.sourceRef).filter((r): r is string => Boolean(r)), restrictions };
}
