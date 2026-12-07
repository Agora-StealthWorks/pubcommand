import { appendOrgAudit, appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { EDITOR_FIELDS, PUBLICATION_FIELDS, type FieldDef } from "../../../../../modules/pubsetup/fields";
import { PUBLISHER_TYPES, isOneOf } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { pushRegistryToSetup, setupRecordNotice, warningText } from "../ispy/setup-sync";
import { ensureSetupEditorsForGuru, setupEditorsNotice } from "../ispy/setup-editors";
import { clearRegistryCache, normalizeName, normalizePubCode, recheckReviewsNamed, refreshPromoTypes } from "../promo-model/registry-links";
import { formFrom, saveEditorRecord, savePublicationRecord } from "../pubsetup/records";
import { GURU_ROLE_LABELS, isGuruRole } from "./guru-roles";
import { applyRegistryBrandLink, renameOrgBrandOf } from "./org-brand";
import { parseTypeInput } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { unifyBrandIds } from "./one-brand";

/**
 * Editing a record from its profile (console → Publications → a publisher, brand, publication or guru). Every edit
 * writes to the ONE owner record (docs/DATA-MODEL.md):
 *
 * - identity (name, aliases, pub code, funnel, type, domains, the linked PubCommand brand) → the registry tables
 *   (ispy_publishers, ispy_brands, ispy_publications, ispy_gurus). A publication's new name and code then go to its
 *   Publication Setup record through the registry ↔ Setup sync (features/ispy/setup-sync.ts);
 * - descriptive Publication Setup fields (tagline, descriptions, offers…; a guru's bio) → calendar_publications and
 *   pubsetup_editors through Publication Setup's own save code (features/pubsetup/records.ts), so its validation,
 *   audit, Brain teaching, website refresh and the registry sync all run. That is the organization's wiki record.
 *
 * Every edit is audited on the platform (appendPlatformAudit) and, for a record an organization owns or is linked
 * to, on that organization (appendOrgAudit). Callers rewrite the Brain notes (brain-notes.ts) afterwards.
 */

export type EditResult = { ok: true; notice: string } | { ok: false; error: string };

type Values = Record<string, string | string[] | undefined>;
const str = (v: Values, k: string, max = 500) => String(v[k] ?? "").trim().slice(0, max);
const listOf = (v: Values, k: string) => {
  const raw = v[k];
  const items = (Array.isArray(raw) ? raw : String(raw ?? "").split(/[\n,]+/)).map((s) => s.trim()).filter(Boolean);
  return [...new Set(items)].slice(0, 100);
};

async function audit(actorId: string, action: string, targetType: string, targetId: string, organizationId: string | null, metadata: Prisma.InputJsonValue) {
  await appendPlatformAudit({ actorId, action, targetType, targetId, metadata });
  if (organizationId) await appendOrgAudit(organizationId, { actorId, action, targetType, targetId, metadata }).catch(() => undefined);
}

export async function editPublisher(actorId: string, id: string, v: Values): Promise<EditResult> {
  const name = str(v, "name", 200);
  if (!name) return { ok: false, error: "Give the publisher a name." };
  const type = str(v, "type");
  const before = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { id, deletedAt: null }, select: { name: true, type: true, linkedOrganizationId: true } }));
  if (!before) return { ok: false, error: "That publisher no longer exists." };
  // A publisher that is a PubCommand organization stays a publisher: never a group or an affiliate.
  if (before.linkedOrganizationId && (type === "GROUP" || type === "AFFILIATE")) return { ok: false, error: "This publisher is linked to a PubCommand organization, so it cannot be a group or an affiliate. Unlink it first (Organizations → the organization → Publisher)." };
  // Other names it goes by (the name Reporting's sales use); a rename keeps the old name as an alias.
  let aliases = listOf(v, "aliases").filter((a) => normalizeName(a) !== normalizeName(name));
  if (normalizeName(before.name) !== normalizeName(name) && !aliases.some((a) => normalizeName(a) === normalizeName(before.name))) aliases = [...aliases, before.name];
  const data = {
    name,
    aliases,
    type: isOneOf(PUBLISHER_TYPES, type) ? type : before.type,
    domains: [...new Set(listOf(v, "domains").map((d) => d.toLowerCase()))],
    notes: str(v, "notes", 2000) || null,
    // Only a group has several niches: a publisher that stops being a group drops them (its feed stays).
    ...(isOneOf(PUBLISHER_TYPES, type) && type !== "GROUP" ? { feeds: [] as string[] } : {}),
  };
  await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data }));
  clearRegistryCache();
  await audit(actorId, "ispy.publisher.updated", "ispy_publisher", id, before.linkedOrganizationId, { via: "profile", renamed: before.name !== name, type: data.type, aliases: aliases.length });
  // Unlinked promo fields that name it (its name or an alias) link now (after the response; never fails the save).
  recheckReviewsNamed([name, ...aliases], actorId, "profile");
  return { ok: true, notice: `${name} saved.` };
}

export async function editBrand(actorId: string, id: string, v: Values): Promise<EditResult> {
  const name = str(v, "name", 200);
  if (!name) return { ok: false, error: "Give the brand a name." };
  const b = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id, deletedAt: null }, select: { name: true, linkedBrandId: true, publisher: { select: { linkedOrganizationId: true } } } }));
  if (!b) return { ok: false, error: "That brand no longer exists." };
  // The linked PubCommand brand must be one of the publisher's organization's brands (or none).
  const raw = str(v, "linkedBrandId");
  let linkedBrandId: string | null = b.linkedBrandId;
  if (v.linkedBrandId !== undefined) {
    if (!raw) linkedBrandId = null;
    else {
      const ok = b.publisher.linkedOrganizationId ? await ispyDb((tx) => tx.brand.findFirst({ where: { id: raw, organizationId: b.publisher.linkedOrganizationId! }, select: { id: true } })) : null;
      if (!ok) return { ok: false, error: "Pick one of the linked organization's brands." };
      const taken = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { linkedBrandId: raw, deletedAt: null, NOT: { id } }, select: { name: true } }));
      if (taken) return { ok: false, error: `That PubCommand brand is already the registry brand ${taken.name}.` };
      linkedBrandId = raw;
    }
  }
  // The old name stays as an alias (as publishers and publications keep theirs).
  const aliases = [...new Set([...listOf(v, "aliases"), ...(b.name !== name ? [b.name] : [])])].filter((a) => normalizeName(a) !== normalizeName(name));
  const step = await ispyDb(async (tx) => {
    const linked = await applyRegistryBrandLink(tx, id, linkedBrandId);
    if (!linked.ok) return linked;
    await tx.ispyBrand.update({ where: { id }, data: { name, aliases } });
    return { ok: true as const, renamed: await renameOrgBrandOf(tx, id, name, b.name) };
  });
  if (!step.ok) return step;
  clearRegistryCache();
  await audit(actorId, "ispy.brand.updated", "ispy_brand", id, b.publisher.linkedOrganizationId, { via: "profile", linked: Boolean(linkedBrandId) });
  // Linked: the registry row takes the organization brand's id (one brand record); the old id redirects.
  if (linkedBrandId) await ispyDb((tx) => unifyBrandIds(tx, actorId, [id]));
  // Unlinked promo fields that name the brand (its name or an alias) link to its publisher now (never fails the save).
  recheckReviewsNamed([name, ...aliases], actorId, "profile");
  if (step.renamed) await appendOrgAudit(step.renamed.organizationId, { actorId, action: "brand.updated", targetType: "brand", targetId: step.renamed.brandId, metadata: { via: "registry", name } });
  return { ok: true, notice: `${name} saved.` };
}

/** A publication's identity: name (the old one stays as an alias), aliases, pub code (unique per publisher), funnel. */
export async function editPublicationIdentity(actorId: string, id: string, v: Values): Promise<EditResult> {
  const name = str(v, "name", 200);
  if (!name) return { ok: false, error: "Give the publication a name." };
  const p = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { id, deletedAt: null }, select: { name: true, code: true, funnel: true, publisherId: true, linkedOrganizationId: true, publisher: { select: { linkedOrganizationId: true } } } }));
  if (!p) return { ok: false, error: "That publication no longer exists." };
  const code = normalizePubCode(str(v, "code", 40)) || null;
  // The publication type: a key from Console → Admin Settings → Publication types (its archived type stays valid).
  const parsedType = parseTypeInput(await loadPublicationTypes(), str(v, "funnel"), p.funnel);
  if ("error" in parsedType) return { ok: false, error: parsedType.error };
  const funnel = parsedType.key;
  if (code) {
    const clash = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { publisherId: p.publisherId, code, deletedAt: null, NOT: { id } }, select: { name: true } }));
    if (clash) return { ok: false, error: `${clash.name} already has the pub code ${code} under this publisher.` };
  }
  let aliases = listOf(v, "aliases");
  if (normalizeName(p.name) !== normalizeName(name) && !aliases.some((a) => normalizeName(a) === normalizeName(p.name))) aliases = [...aliases, p.name];
  await ispyDb(async (tx) => {
    await tx.ispyPublication.update({ where: { id }, data: { name, aliases, code, funnel } });
    // Promos linked to it take their front-end/back-end from its funnel.
    if (funnel !== p.funnel) {
      // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
      const linked = await tx.promo.findMany({ where: { publicationRefId: id }, select: { id: true } });
      await refreshPromoTypes(tx, linked.map((x) => x.id), actorId);
    }
  }, { timeout: 120_000 });
  clearRegistryCache();
  // Its Publication Setup record caches the name and code: they follow (a clashing code is left, with a warning).
  const synced = await pushRegistryToSetup(id, actorId).catch(() => null);
  await audit(actorId, "ispy.publication.updated", "ispy_publication", id, p.linkedOrganizationId ?? p.publisher.linkedOrganizationId, { via: "profile", code, funnel, renamed: p.name !== name });
  return { ok: true, notice: [`${name} saved.`, setupRecordNotice(synced?.setupRecord), ...warningText(synced?.warnings ?? [])].filter(Boolean).join(" ") };
}

/** The Publication Setup fields a profile edits (the rest of the record keeps its stored values). Frequency follows the publishing schedule. */
export const SETUP_EDIT_KEYS = ["tagline", "status", "description", "longDescription", "positioning", "audience", "websiteUrl", "signupUrl", "retailPrice", "lifetimePrice", "otherRetailPrice", "pricingNotes", "orderFormUrl", "priceStatus", "offers"] as const;
export const EDITOR_EDIT_KEYS = ["title", "shortBio", "longBio", "specialties"] as const;

const selectOf = (defs: readonly FieldDef[]) => Object.fromEntries(defs.map((d) => [d.key, true])) as Record<string, true>;

/** Offers rows sent as offers.<i>.label / price / term. */
export function offersFrom(v: Values): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < 12; i += 1) {
    const row = { label: str(v, `offers.${i}.label`, 120), price: str(v, `offers.${i}.price`, 40), term: str(v, `offers.${i}.term`, 120) };
    if (row.label || row.price || row.term) rows.push(row);
  }
  return rows;
}

/** A publication's Publication Setup (wiki) details, saved through Publication Setup's own save. */
export async function editPublicationSetup(actorId: string, id: string, v: Values): Promise<EditResult> {
  const p = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { id, deletedAt: null }, select: { linkedCalendarPublicationId: true } }));
  if (!p?.linkedCalendarPublicationId) return { ok: false, error: "This publication is not in Publication Setup." };
  const stored = await ispyDb((tx) =>
    tx.calendarPublication.findFirst({ where: { id: p.linkedCalendarPublicationId!, deletedAt: null }, select: { ...selectOf(PUBLICATION_FIELDS), id: true, organizationId: true, brandId: true } as Prisma.CalendarPublicationSelect }),
  ) as (Record<string, unknown> & { id: string; organizationId: string; brandId: string }) | null;
  if (!stored) return { ok: false, error: "Its Publication Setup record no longer exists." };
  const sent: Record<string, unknown> = {};
  for (const key of SETUP_EDIT_KEYS) {
    if (key === "offers") {
      if (v["offers.sent"] !== undefined) sent.offers = offersFrom(v);
    } else if (v[key] !== undefined) sent[key] = str(v, key, 8000);
  }
  const result = await savePublicationRecord({ organizationId: stored.organizationId, brandId: stored.brandId, actorId, canConfirmPrices: true }, formFrom(PUBLICATION_FIELDS, stored, sent), stored.id);
  if (!result.ok) return { ok: false, error: result.error };
  await appendPlatformAudit({ actorId, action: "pubsetup.publication.updated", targetType: "calendar_publication", targetId: stored.id, metadata: { via: "publications_profile", ispyPublicationId: id, fields: Object.keys(sent) } });
  return { ok: true, notice: ["Publication Setup details saved.", ...(result.warnings ?? [])].join(" ") };
}

export async function editGuru(actorId: string, id: string, v: Values): Promise<EditResult> {
  const name = str(v, "name", 200);
  if (!name) return { ok: false, error: "Give the guru a name." };
  const g = await ispyDb((tx) => tx.ispyGuru.findUnique({ where: { id }, select: { name: true, feed: true, publisher: { select: { linkedOrganizationId: true } } } }));
  if (!g) return { ok: false, error: "That guru no longer exists." };
  const clash = await ispyDb((tx) => tx.ispyGuru.findFirst({ where: { feed: g.feed, name, NOT: { id } }, select: { id: true } }));
  if (clash) return { ok: false, error: `Another guru is already called ${name}. Merge them in Manage gurus instead.` };
  let aliases = listOf(v, "aliases");
  if (normalizeName(g.name) !== normalizeName(name) && !aliases.some((a) => normalizeName(a) === normalizeName(g.name))) aliases = [...aliases, g.name];
  // The guru owns the name: Publication Setup editors that are this guru take it (Publication Setup holds 120 characters).
  const editors = await ispyDb(async (tx) => {
    await tx.ispyGuru.update({ where: { id }, data: { name, aliases } });
    if (g.name === name) return [];
    const linked = await tx.pubEditor.findMany({ where: { ispyGuruId: id, name: { not: name.slice(0, 120) } }, select: { id: true, name: true, organizationId: true, brandId: true } });
    if (linked.length) await tx.pubEditor.updateMany({ where: { id: { in: linked.map((e) => e.id) } }, data: { name: name.slice(0, 120), updatedById: actorId } });
    return linked;
  });
  clearRegistryCache();
  await audit(actorId, "ispy.guru.updated", "ispy_guru", id, g.publisher?.linkedOrganizationId ?? null, { via: "profile", renamed: g.name !== name, editorsRenamed: editors.length });
  if (editors.length) {
    const { scheduleRefresh } = await import("../pubsetup/records");
    for (const e of editors) {
      await appendOrgAudit(e.organizationId, { actorId, action: "pubsetup.editor.renamed", targetType: "pubsetup_editor", targetId: e.id, metadata: { from: e.name, to: name.slice(0, 120), guruId: id, via: "publications_registry" } });
      // Its Brain note and the brand's websites (after the response; skipped outside a request).
      try {
        scheduleRefresh({ organizationId: e.organizationId, brandId: e.brandId, actorId }, [], [e.id]);
      } catch {
        // Outside a request: nothing to schedule.
      }
    }
  }
  return { ok: true, notice: editors.length ? `${name} saved. ${editors.length} Publication Setup editor${editors.length === 1 ? "" : "s"} renamed too.` : `${name} saved.` };
}

/** The bio of a Publication Setup editor who is this guru, saved through Publication Setup's own save. */
export async function editGuruBio(actorId: string, guruId: string, editorId: string, v: Values): Promise<EditResult> {
  const stored = await ispyDb((tx) =>
    tx.pubEditor.findFirst({ where: { id: editorId, ispyGuruId: guruId, deletedAt: null }, select: { ...selectOf(EDITOR_FIELDS), id: true, organizationId: true, brandId: true } as Prisma.PubEditorSelect }),
  ) as (Record<string, unknown> & { id: string; organizationId: string; brandId: string }) | null;
  if (!stored) return { ok: false, error: "That editor is not linked to this guru any more." };
  const sent: Record<string, unknown> = {};
  for (const key of EDITOR_EDIT_KEYS) {
    if (v[key] === undefined) continue;
    sent[key] = key === "specialties" ? listOf(v, key) : str(v, key, 10_000);
  }
  const result = await saveEditorRecord({ organizationId: stored.organizationId, brandId: stored.brandId, actorId }, formFrom(EDITOR_FIELDS, stored, sent), stored.id);
  if (!result.ok) return { ok: false, error: result.error };
  await appendPlatformAudit({ actorId, action: "pubsetup.editor.updated", targetType: "pubsetup_editor", targetId: stored.id, metadata: { via: "publications_profile", guruId, fields: Object.keys(sent) } });
  return { ok: true, notice: `${result.name}'s bio saved.` };
}

/**
 * Switch a guru's role on a publication (Editor ↔ Contributor) from the guru's or the publication's profile. The link
 * becomes the staff's (source staff), so the publications.auto-map job never changes it again. Audited on the guru.
 * Made an editor: the guru becomes an editor of the publication's Publication Setup record (setup-editors.ts).
 */
export async function setGuruPublicationRole(actorId: string, guruId: string, publicationId: string, role: string): Promise<EditResult> {
  if (!isGuruRole(role)) return { ok: false, error: "Pick Editor or Contributor." };
  const link = await ispyDb((tx) =>
    tx.ispyGuruPublication.findUnique({
      where: { guruId_publicationId: { guruId, publicationId } },
      select: { role: true, source: true, guru: { select: { name: true, publisher: { select: { linkedOrganizationId: true } } } }, publication: { select: { name: true } } },
    }),
  );
  if (!link) return { ok: false, error: "That guru is not on that publication any more." };
  const label = GURU_ROLE_LABELS[role].toLowerCase();
  if (link.role === role && link.source === "staff") return { ok: true, notice: `${link.guru.name} is already ${label} on ${link.publication.name}.` };
  await ispyDb((tx) => tx.ispyGuruPublication.update({ where: { guruId_publicationId: { guruId, publicationId } }, data: { role, source: "staff" } }));
  clearRegistryCache();
  await audit(actorId, "ispy.guru.role_changed", "ispy_guru", guruId, link.guru.publisher?.linkedOrganizationId ?? null, { publicationId, from: link.role, to: role, via: "profile" });
  const editors = role === "editor" ? setupEditorsNotice(await ensureSetupEditorsForGuru(guruId, actorId, "guru_made_editor")) : null;
  return { ok: true, notice: [`${link.guru.name} is now ${label} on ${link.publication.name}.`, editors].filter(Boolean).join(" ") };
}

/** A person confirms a publisher the publications.auto-map job set (publisher_source auto or curated → staff). */
export async function confirmGuruPublisher(actorId: string, guruId: string): Promise<EditResult> {
  const g = await ispyDb((tx) =>
    tx.ispyGuru.findUnique({ where: { id: guruId }, select: { name: true, publisherId: true, publisherSource: true, publisher: { select: { name: true, linkedOrganizationId: true } } } }),
  );
  if (!g) return { ok: false, error: "That guru no longer exists." };
  if (!g.publisherId || !g.publisher) return { ok: false, error: "This guru has no publisher to confirm. Pick one in Manage gurus." };
  if (g.publisherSource === "staff") return { ok: true, notice: `${g.publisher.name} was already confirmed.` };
  await ispyDb((tx) => tx.ispyGuru.update({ where: { id: guruId }, data: { publisherSource: "staff" } }));
  await audit(actorId, "ispy.guru.publisher_confirmed", "ispy_guru", guruId, g.publisher.linkedOrganizationId, { publisherId: g.publisherId, from: g.publisherSource });
  return { ok: true, notice: `${g.publisher.name} confirmed as ${g.name}'s publisher.` };
}
