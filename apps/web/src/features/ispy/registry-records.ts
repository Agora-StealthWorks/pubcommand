import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { FEEDS, isOneOf } from "../../../../../modules/ispy/index";
import { applyRegistryBrandLink, ensureOrgBrandForRegistryBrand, renameOrgBrandOf } from "../publications/org-brand";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { duplicateError } from "../publications/quick-add";
import { unifyBrandIds } from "../publications/one-brand";
import { recheckReviewsNamed } from "../promo-model/registry-links";
import { ispyDb } from "./db";
import { ensureSetupEditorsForGuru, setupEditorsNotice } from "./setup-editors";
import { markCopiesStale } from "./structure";

/**
 * Saving a registry brand or guru (create or update): the one code path behind Console → Publications' brand and guru
 * forms (registry-actions.ts saveBrandAction, console-actions.ts saveGuru) and the platform agents' registry tools
 * (features/agents/platform-registry-tools.ts), so both keep the same rules: no duplicate names or aliases, a rename
 * keeping the old name as an alias, the PubCommand brand link, Publication Setup editors for editor gurus, the audit
 * and the Brain notes.
 */

export type RecordSaveResult = { ok: true; id: string; notice: string } | { ok: false; error: string };

class BrandLinkRefused extends Error {}

export type BrandSaveInput = {
  /** null: a new brand. */
  id: string | null;
  publisherId: string;
  name: string;
  aliases: string[];
  /** A PubCommand brand to link (one of the publisher's organization's), or null for none. */
  linkedBrandId: string | null;
  via?: string;
};

export async function saveRegistryBrand(input: BrandSaveInput, actorId: string): Promise<RecordSaveResult> {
  const { id, publisherId, linkedBrandId } = input;
  const name = input.name.trim().slice(0, 200);
  if (!publisherId || !name) return { ok: false, error: "A brand needs a publisher and a name." };
  if (linkedBrandId) {
    const taken = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { linkedBrandId, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) return { ok: false, error: `That PubCommand brand is already the iSpy brand ${taken.name}.` };
  }
  const previous = id ? await ispyDb((tx) => tx.ispyBrand.findUnique({ where: { id }, select: { name: true } })) : null;
  // A rename keeps the old name as an alias (as Edit brand and the other records do).
  const aliases = [...new Set([...input.aliases, ...(previous && previous.name !== name ? [previous.name] : [])])].filter((a) => a.trim().toLowerCase() !== name.trim().toLowerCase());
  const data = { publisherId, name, aliases };
  if (!id) {
    const duplicate = await duplicateError("brand", [name, ...data.aliases], { publisherId });
    if (duplicate) return { ok: false, error: duplicate };
  }
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyBrand.update({ where: { id }, data, select: { id: true } }) : await tx.ispyBrand.create({ data, select: { id: true } });
    // Its publications carry the PubCommand brand too (what teaches that brand's Brain); a deliberate unlink is remembered.
    // A new brand with none picked is linked below (ensureOrgBrandForRegistryBrand).
    if (id || linkedBrandId) {
      const linked = await applyRegistryBrandLink(tx, saved.id, linkedBrandId);
      // Throw: the whole save rolls back (a move to another organization's publisher must not half-happen).
      if (!linked.ok) throw new BrandLinkRefused(linked.error);
    }
    const renamed = await renameOrgBrandOf(tx, saved.id, name, previous?.name ?? name);
    for (const p of await tx.ispyPublication.findMany({ where: { brandId: saved.id }, select: { id: true } })) await markCopiesStale(tx, { publicationId: p.id });
    return { ...saved, renamed };
  }).catch((error: unknown) => {
    if (error instanceof BrandLinkRefused) return { error: error.message };
    throw error;
  });
  if ("error" in row) return { ok: false, error: row.error };
  if (row.renamed) await appendOrgAudit(row.renamed.organizationId, { actorId, action: "brand.updated", targetType: "brand", targetId: row.renamed.brandId, metadata: { via: "registry", name } });
  await appendPlatformAudit({ actorId, action: id ? "ispy.brand.updated" : "ispy.brand.created", targetType: "ispy_brand", targetId: row.id, metadata: { linked: Boolean(linkedBrandId), ...(input.via ? { via: input.via } : {}) } });
  // Linked: the registry row takes the organization brand's id (one brand record).
  let brandId = row.id;
  if (linkedBrandId) {
    const changed = await ispyDb((tx) => unifyBrandIds(tx, actorId, [row.id]));
    brandId = changed.find((c) => c.from === row.id)?.to ?? row.id;
  }
  scheduleRecordNotes("ispy_brand", brandId);
  // Unlinked promo fields that name the brand link to its publisher now (after the response; never fails the save).
  recheckReviewsNamed([name, ...data.aliases], actorId, "registry_form");
  // No PubCommand brand picked: under a publisher linked to an organization, it gets (or makes) that organization's brand.
  const org = linkedBrandId || id ? null : await ensureOrgBrandForRegistryBrand(brandId, actorId).catch((error: unknown) => {
    console.error("[publications] brand → organization failed", error);
    return null;
  });
  const notice = org?.status === "created" ? `${name} saved, and added to its organization's brands.` : org?.status === "linked" ? `${name} saved and linked to its organization's brand.` : `${name} saved.`;
  return { ok: true, id: brandId, notice };
}

export type GuruSaveInput = {
  /** null: a new guru. */
  id: string | null;
  name: string;
  feed: string;
  aliases: string[];
  publisherId: string | null;
  notes: string | null;
  isIgnored: boolean;
  isSecondaryVoice: boolean;
  via?: string;
};

export async function saveRegistryGuru(input: GuruSaveInput, actorId: string): Promise<RecordSaveResult> {
  const { id, feed } = input;
  const name = input.name.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Give the guru a name." };
  if (!isOneOf(FEEDS, feed)) return { ok: false, error: "Pick a feed." };
  const data = { name, feed, aliases: input.aliases, publisherId: input.publisherId, notes: input.notes, isIgnored: input.isIgnored, isSecondaryVoice: input.isSecondaryVoice };
  // A new guru is refused when its name or an alias matches a guru of the feed, removed ones included (as Quick add).
  if (!id) {
    const duplicate = await duplicateError("guru", [name, ...data.aliases], { feed });
    if (duplicate) return { ok: false, error: duplicate };
  }
  const clash = await ispyDb((tx) => tx.ispyGuru.findFirst({ where: { feed, name, ...(id ? { NOT: { id } } : {}) }, select: { id: true } }));
  if (clash) return { ok: false, error: `${name} is already a guru in this feed.` };
  // A publisher a person picks (or clears) is theirs: the publications.auto-map job never changes it.
  const before = id ? await ispyDb((tx) => tx.ispyGuru.findUnique({ where: { id }, select: { publisherId: true } })) : null;
  const publisherChanged = id ? before?.publisherId !== data.publisherId : Boolean(data.publisherId);
  const saved = { ...data, ...(publisherChanged ? { publisherSource: "staff" } : {}) };
  const row = id ? await ispyDb((tx) => tx.ispyGuru.update({ where: { id }, data: saved, select: { id: true } })) : await ispyDb((tx) => tx.ispyGuru.create({ data: saved, select: { id: true } }));
  scheduleRecordNotes("ispy_guru", row.id);
  await appendPlatformAudit({
    actorId,
    action: id ? "ispy.guru.updated" : "ispy.guru.created",
    targetType: "ispy_guru",
    targetId: row.id,
    metadata: { ...(publisherChanged ? { publisherId: data.publisherId, publisherSource: "staff" } : {}), ...(input.via ? { via: input.via } : {}) },
  });
  // An editor guru of an organization's publisher (one no longer ignored, say) is a Publication Setup editor there.
  const editors = !data.isIgnored ? setupEditorsNotice(await ensureSetupEditorsForGuru(row.id, actorId, "guru_saved")) : null;
  return { ok: true, id: row.id, notice: [`${name} saved.`, editors].filter(Boolean).join(" ") };
}
