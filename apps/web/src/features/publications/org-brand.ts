import { slugifyName } from "@pubcommand/core";
import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { clearRegistryCache } from "../promo-model/registry-links";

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
export type OrgBrandResult = { status: "created" | "linked"; brandId: string; organizationId: string } | { status: "skipped"; reason: string };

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
      const made = await tx.brand.create({ data: { organizationId: org.id, name: b.name.slice(0, 80), slug, niche }, select: { id: true } });
      await tx.workspace.create({ data: { organizationId: org.id, brandId: made.id, name: "General", slug: "general" } });
      brandId = made.id;
      status = "created";
    }
    await tx.ispyBrand.update({ where: { id: b.id }, data: { linkedBrandId: brandId } });
    await tx.ispyPublication.updateMany({ where: { brandId: b.id, deletedAt: null }, data: { linkedBrandId: brandId, linkedOrganizationId: org.id } });
    return { status, brandId, organizationId: org.id };
  });
  if (result.status === "skipped") return result;
  clearRegistryCache();
  if (result.status === "created") {
    await appendOrgAudit(result.organizationId, { actorId, action: "brand.created", targetType: "brand", targetId: result.brandId, metadata: { via: "registry", ispyBrandId } });
  }
  await appendPlatformAudit({ actorId, action: "ispy.brand.linked", targetType: "ispy_brand", targetId: ispyBrandId, metadata: { brandId: result.brandId, organizationId: result.organizationId, created: result.status === "created" } });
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
