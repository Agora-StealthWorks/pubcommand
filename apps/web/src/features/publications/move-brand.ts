import { appendPlatformAudit } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { saveRegistryPublication } from "../ispy/registry-save";
import { scheduleRecordNotes } from "./brain-notes";

/**
 * "Move publications to another brand" on a brand's page (console → Publications → a brand): every live publication of
 * the brand moves to the brand picked, which may be under another publisher of the same feed. Each publication goes
 * through saveRegistryPublication (the one publication save), so its lists, mail, inboxes, rules and promos follow it to
 * the new publisher, its Publication Setup record stays linked and everything is audited as a normal edit
 * (`ispy.publication.updated`, via "move_brand").
 *
 * A publication whose Publication Setup record belongs to a PubCommand brand that the target is not linked to is
 * skipped and named (its record decides its brand, so moving it here would not stick). A pub code already used under
 * the target's publisher is skipped too. The brand itself stays (empty when everything moved): remove it or keep it.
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

  // The target's PubCommand brand's organization: a publication without a record takes that link with it.
  const intoOrg = into.linkedBrandId ? (await ispyDb((tx) => tx.brand.findUnique({ where: { id: into.linkedBrandId! }, select: { organizationId: true } })))?.organizationId ?? null : null;

  const moved: string[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const p of pubs) {
    const record = p.linkedCalendarPublicationId ? recordOf.get(p.linkedCalendarPublicationId) : undefined;
    // Its record decides its brand and publisher: only a target linked to that brand, under that organization's publisher.
    if (record && (record.brandId !== into.linkedBrandId || into.publisher.linkedOrganizationId !== record.organizationId)) {
      skipped.push({ name: p.name, reason: `its Publication Setup record is in the PubCommand brand ${brandNames.get(record.brandId) ?? "another brand"}, and ${into.name} is not linked to it` });
      continue;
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
        if (!record && into.linkedBrandId) await tx.ispyPublication.update({ where: { id: p.id }, data: { linkedBrandId: into.linkedBrandId, linkedOrganizationId: intoOrg } });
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
