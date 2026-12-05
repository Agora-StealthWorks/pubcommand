import { slugifyName } from "@pubcommand/core";
import { appendOrgAudit, appendPlatformAudit, seedContentRestrictions } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { ensureIspyBrand, ensurePublisherForOrg } from "../ispy/structure";
import { clearRegistryCache } from "../promo-model/registry-links";
import { reidentifyBrand } from "./one-brand";

/**
 * A registry brand (console → Publications) under a publisher linked to an organization is a brand of that
 * organization. Linking a publisher copies the organization's brands into the registry (link.ts ensureIspyBrand); this
 * is the other direction: a brand added in the console reaches the organization.
 *
 * - The organization's brand with the same name (or one of the registry brand's aliases) is linked, never duplicated
 *   (AGENTS.md "One record per real thing"), unless another registry brand already holds it: then nothing changes.
 * - Otherwise a new organization brand is made, with its "General" workspace (as Settings → Brands → Add does), the
 *   niche of the organization's other brands (else from the publisher's feed).
 * - The registry brand's publications carry the brand and organization, as when staff link a brand by hand.
 * - Audited on the organization (`brand.created`, via `registry`) and on the platform (`ispy.brand.linked`).
 *
 * Groups and affiliates are never organizations' publishers, so their brands are left alone. Idempotent.
 */
export type OrgBrandResult = { status: "created" | "linked"; brandId: string; organizationId: string; /** The registry brand's id now (the organization brand's: one brand record). */ registryId: string } | { status: "skipped"; reason: string };

const nicheOfFeed = (feed: string | null | undefined) => (feed === "HEALTH" ? "health" : "finance");

export async function ensureOrgBrandForRegistryBrand(ispyBrandId: string, actorId: string | null): Promise<OrgBrandResult> {
  const result = await ispyDb(async (tx): Promise<OrgBrandResult> => {
    // One at a time per registry brand: two saves at once must not make two organization brands.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`registry-org-brand:${ispyBrandId}`}))`;
    const b = await tx.ispyBrand.findFirst({
      where: { id: ispyBrandId, deletedAt: null },
      select: { id: true, name: true, aliases: true, linkedBrandId: true, publisher: { select: { type: true, feed: true, deletedAt: true, linkedOrganizationId: true } } },
    });
    if (!b) return { status: "skipped", reason: "no such brand" };
    if (b.linkedBrandId) return { status: "skipped", reason: "already linked" };
    if (await tx.ispySetting.findUnique({ where: { key: brandUnlinkedKey(b.id) }, select: { key: true } })) return { status: "skipped", reason: "staff unlinked it" };
    const orgId = b.publisher.linkedOrganizationId;
    if (!orgId || b.publisher.deletedAt || b.publisher.type === "GROUP" || b.publisher.type === "AFFILIATE") return { status: "skipped", reason: "publisher not linked to an organization" };
    const org = await tx.organization.findFirst({ where: { id: orgId, deletedAt: null }, select: { id: true, brands: { select: { id: true, name: true, slug: true, niche: true } } } });
    if (!org) return { status: "skipped", reason: "organization removed" };

    const names = new Set([b.name, ...b.aliases].map(canonListName).filter(Boolean));
    const same = org.brands.find((brand) => names.has(canonListName(brand.name)));
    let brandId: string;
    let status: "created" | "linked";
    if (same) {
      const holder = await tx.ispyBrand.findFirst({ where: { linkedBrandId: same.id, deletedAt: null }, select: { name: true } });
      if (holder) return { status: "skipped", reason: `the organization's brand ${same.name} is already the registry brand ${holder.name}` };
      brandId = same.id;
      status = "linked";
    } else {
      const base = slugifyName(b.name) || "brand";
      const taken = new Set(org.brands.map((brand) => brand.slug));
      let slug = base;
      for (let n = 2; taken.has(slug); n += 1) slug = `${base.slice(0, 36)}-${n}`;
      const niche = org.brands.find((brand) => brand.niche && brand.niche !== "general")?.niche ?? nicheOfFeed(b.publisher.feed);
      // One brand record: the organization brand is made with the registry brand's id.
      const free = !(await tx.brand.findUnique({ where: { id: b.id }, select: { id: true } }));
      const made = await tx.brand.create({ data: { ...(free ? { id: b.id } : {}), organizationId: org.id, name: b.name.slice(0, 80), slug, niche }, select: { id: true } });
      await tx.workspace.create({ data: { organizationId: org.id, brandId: made.id, name: "General", slug: "general" } });
      await seedContentRestrictions(tx, org.id, made.id);
      brandId = made.id;
      status = "created";
    }
    await tx.ispyBrand.update({ where: { id: b.id }, data: { linkedBrandId: brandId } });
    await tx.ispyPublication.updateMany({ where: { brandId: b.id, deletedAt: null }, data: { linkedBrandId: brandId, linkedOrganizationId: org.id } });
    // Linked to an existing organization brand: the registry row takes its id (one brand record).
    const registryId = (await reidentifyBrand(tx, b.id, brandId, actorId)) ? brandId : b.id;
    return { status, brandId, organizationId: org.id, registryId };
  });
  if (result.status === "skipped") return result;
  clearRegistryCache();
  if (result.status === "created") {
    await appendOrgAudit(result.organizationId, { actorId, action: "brand.created", targetType: "brand", targetId: result.brandId, metadata: { via: "registry", ispyBrandId } });
  }
  await appendPlatformAudit({ actorId, action: "ispy.brand.linked", targetType: "ispy_brand", targetId: result.registryId, metadata: { brandId: result.brandId, organizationId: result.organizationId, created: result.status === "created" } });
  return result;
}

/**
 * Every live registry brand with no organization brand under a publisher linked to an organization (the nightly
 * ispy.sync-publication-setup job; also after a publisher is linked). Returns what happened to each.
 */
export async function syncRegistryBrandsToOrganizations(actorId: string | null, options: { publisherId?: string } = {}): Promise<{ created: number; linked: number; skipped: { id: string; name: string; reason: string }[] }> {
  const rows = await ispyDb((tx) =>
    tx.ispyBrand.findMany({
      where: { deletedAt: null, linkedBrandId: null, ...(options.publisherId ? { publisherId: options.publisherId } : {}), publisher: { deletedAt: null, linkedOrganizationId: { not: null }, type: { notIn: ["GROUP", "AFFILIATE"] } } },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  );
  const out = { created: 0, linked: 0, skipped: [] as { id: string; name: string; reason: string }[] };
  for (const row of rows) {
    const r: OrgBrandResult = await ensureOrgBrandForRegistryBrand(row.id, actorId).catch((error: unknown): OrgBrandResult => ({ status: "skipped", reason: error instanceof Error ? error.message.slice(0, 200) : "failed" }));
    if (r.status === "created") out.created += 1;
    else if (r.status === "linked") out.linked += 1;
    else if ("reason" in r) out.skipped.push({ id: row.id, name: row.name, reason: r.reason });
  }
  return out;
}

// ── Keeping the two brand records in step ───────────────────────────────────

/**
 * ispy_settings key set when staff unlink a registry brand from its organization brand on purpose (Edit brand → no
 * PubCommand brand), or delete the organization brand in Settings: the automatic link above then leaves it alone.
 * Cleared when staff link it again.
 */
export const brandUnlinkedKey = (ispyBrandId: string) => `brand-unlinked:${ispyBrandId}`;

type Tx = Parameters<Parameters<typeof ispyDb>[0]>[0];

/**
 * Set (or clear) a registry brand's PubCommand brand, the one way every edit path does it: the brand's publications
 * carry the brand and its organization, a deliberate unlink is remembered, a link clears that memory. Refused when the
 * brand's publications have Publication Setup records in another PubCommand brand (they would be moved back).
 */
export async function applyRegistryBrandLink(tx: Tx, ispyBrandId: string, linkedBrandId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = await tx.ispyBrand.findUnique({ where: { id: ispyBrandId }, select: { linkedBrandId: true, publisher: { select: { linkedOrganizationId: true } } } });
  if (!current) return { ok: false, error: "That brand no longer exists." };
  // The PubCommand brand must be a brand of the publisher's organization (also after a move to another publisher).
  const target = linkedBrandId ? await tx.brand.findUnique({ where: { id: linkedBrandId }, select: { organizationId: true } }) : null;
  if (linkedBrandId && !target) return { ok: false, error: "That PubCommand brand no longer exists." };
  if (target && target.organizationId !== current.publisher.linkedOrganizationId) {
    return { ok: false, error: "That PubCommand brand belongs to another organization than this brand's publisher. Unlink it first (no PubCommand brand), or pick one of the publisher's organization's brands." };
  }
  if (current.linkedBrandId === linkedBrandId) return { ok: true };
  if (linkedBrandId && target) {
    const records = await tx.ispyPublication.findMany({ where: { brandId: ispyBrandId, deletedAt: null, linkedCalendarPublicationId: { not: null } }, select: { linkedCalendarPublicationId: true } });
    const elsewhere = records.length
      ? await tx.calendarPublication.count({ where: { id: { in: records.map((r) => r.linkedCalendarPublicationId!) }, NOT: { brandId: linkedBrandId } } })
      : 0;
    if (elsewhere) return { ok: false, error: `${elsewhere} of this brand's publications have Publication Setup records in another PubCommand brand. Move them in Publication Setup first.` };
    await tx.ispyBrand.update({ where: { id: ispyBrandId }, data: { linkedBrandId } });
    await tx.ispyPublication.updateMany({ where: { brandId: ispyBrandId, deletedAt: null }, data: { linkedBrandId, linkedOrganizationId: target.organizationId } });
    await tx.ispySetting.deleteMany({ where: { key: brandUnlinkedKey(ispyBrandId) } });
  } else {
    await tx.ispyBrand.update({ where: { id: ispyBrandId }, data: { linkedBrandId: null } });
    await tx.ispyPublication.updateMany({ where: { brandId: ispyBrandId, deletedAt: null, linkedBrandId: current.linkedBrandId }, data: { linkedBrandId: null } });
    await rememberBrandUnlinked(tx, ispyBrandId);
  }
  return { ok: true };
}

async function rememberBrandUnlinked(tx: Tx, ispyBrandId: string) {
  await tx.ispySetting.upsert({ where: { key: brandUnlinkedKey(ispyBrandId) }, create: { key: brandUnlinkedKey(ispyBrandId), value: { at: new Date().toISOString() } }, update: { value: { at: new Date().toISOString() } } });
}

/**
 * A registry brand renamed in the console: its organization brand takes the name (Settings shows the same name).
 * Callers pass `previous` (the registry name before the save): nothing happens unless it changed, so linking or an
 * alias edit never renames the organization's brand.
 */
export async function renameOrgBrandOf(tx: Tx, ispyBrandId: string, name: string, previous: string | null = null): Promise<{ organizationId: string; brandId: string } | null> {
  if (previous !== null && previous === name) return null;
  const row = await tx.ispyBrand.findUnique({ where: { id: ispyBrandId }, select: { linkedBrandId: true } });
  if (!row?.linkedBrandId) return null;
  const brand = await tx.brand.findUnique({ where: { id: row.linkedBrandId }, select: { id: true, name: true, organizationId: true } });
  const next = name.slice(0, 80);
  if (!brand || brand.name === next) return null;
  await tx.brand.update({ where: { id: brand.id }, data: { name: next } });
  return { organizationId: brand.organizationId, brandId: brand.id };
}

/**
 * Organization Settings → Brands, the other direction:
 * - created: under the organization's publisher (never a new publisher), it gets its registry brand (ensureIspyBrand);
 * - renamed: the registry brand takes the name and keeps the old one as an alias;
 * - about to be deleted: registry links to it and to its Publication Setup records (deleted with it) are cleared,
 *   and the registry brand is remembered as unlinked so it is not given a new organization brand.
 * Each is audited on the platform; never throws into the Settings action.
 */
export async function onOrgBrandCreated(organizationId: string, brandId: string, actorId: string | null): Promise<void> {
  const made = await ispyDb(async (tx) => {
    const publisherId = await ensurePublisherForOrg(tx, organizationId, { create: false });
    return publisherId ? ensureIspyBrand(tx, publisherId, brandId) : null;
  }).catch((error: unknown) => {
    console.error("[publications] org brand → registry failed", error);
    return null;
  });
  if (!made) return;
  clearRegistryCache();
  await appendPlatformAudit({ actorId, action: "ispy.brand.linked", targetType: "ispy_brand", targetId: made, metadata: { brandId, organizationId, via: "organization_settings" } });
}

export async function onOrgBrandRenamed(brandId: string, name: string, actorId: string | null): Promise<void> {
  const changed = await ispyDb(async (tx) => {
    const rows = await tx.ispyBrand.findMany({ where: { linkedBrandId: brandId, deletedAt: null }, select: { id: true, name: true, aliases: true } });
    for (const r of rows) {
      if (r.name === name) continue;
      const aliases = [...new Set([...r.aliases, r.name].filter((a) => canonListName(a) !== canonListName(name)))];
      await tx.ispyBrand.update({ where: { id: r.id }, data: { name, aliases } });
    }
    return rows.filter((r) => r.name !== name).map((r) => r.id);
  }).catch((error: unknown) => {
    console.error("[publications] org brand rename → registry failed", error);
    return [] as string[];
  });
  if (!changed.length) return;
  clearRegistryCache();
  for (const id of changed) await appendPlatformAudit({ actorId, action: "ispy.brand.updated", targetType: "ispy_brand", targetId: id, metadata: { via: "organization_settings", renamed: true } });
}

/** The Publication Setup records of an organization brand: collected before it is deleted (they are deleted with it). */
export async function orgBrandRecordIds(brandId: string): Promise<string[]> {
  return ispyDb(async (tx) => (await tx.calendarPublication.findMany({ where: { brandId }, select: { id: true } })).map((r) => r.id));
}

/** After an organization brand was deleted: clear registry links to it and to its (deleted) Publication Setup records. */
export async function onOrgBrandDeleted(brandId: string, recordIds: readonly string[], actorId: string | null): Promise<void> {
  const cleared = await ispyDb(async (tx) => {
    const brands = await tx.ispyBrand.findMany({ where: { linkedBrandId: brandId }, select: { id: true } });
    await tx.ispyBrand.updateMany({ where: { linkedBrandId: brandId }, data: { linkedBrandId: null } });
    for (const b of brands) await rememberBrandUnlinked(tx, b.id);
    await tx.ispyPublication.updateMany({ where: { linkedBrandId: brandId }, data: { linkedBrandId: null } });
    if (recordIds.length) await tx.ispyPublication.updateMany({ where: { linkedCalendarPublicationId: { in: [...recordIds] } }, data: { linkedCalendarPublicationId: null } });
    return brands.map((b) => b.id);
  }).catch((error: unknown) => {
    console.error("[publications] org brand delete → registry failed", error);
    return [] as string[];
  });
  if (!cleared.length) return;
  clearRegistryCache();
  for (const id of cleared) await appendPlatformAudit({ actorId, action: "ispy.brand.unlinked", targetType: "ispy_brand", targetId: id, metadata: { brandId, via: "organization_settings" } });
}

/**
 * A publisher form (Manage, iSpy console) changed the publisher's organization: it goes through Link to publisher or
 * Unlink, never a bare column write, so the organization's brands and Publication Setup records come in and an unlink
 * is remembered. The type staff picked in the form is kept. An unchanged link still gets the publisher's registry
 * brands made organization brands. Returns a sentence to add to the form's notice ("" when nothing to say).
 */
export async function applyPublisherOrganization(publisherId: string, before: string | null, after: string | null, actorId: string): Promise<string> {
  const { linkOrganizationToPublisher, unlinkOrganizationPublisher } = await import("./link");
  if (before === after) {
    if (after) await syncRegistryBrandsToOrganizations(actorId, { publisherId }).catch((error: unknown) => console.error("[publications] brand sync failed", error));
    return "";
  }
  if (before) await unlinkOrganizationPublisher({ organizationId: before, actorId }).catch((error: unknown) => console.error("[publications] unlink failed", error));
  if (!after) return " Unlinked from its organization.";
  const linked = await linkOrganizationToPublisher({ organizationId: after, publisherId, actorId, keepType: true });
  return linked.ok ? " Linked to its organization: its brands and Publication Setup publications are in." : ` Linking the organization failed: ${linked.error}`;
}
