import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRegistryIndex } from "../promo-model/registry-core";
import { countRegistryLinks, standardRecordsView } from "./standard-records";

/**
 * Publishers & gurus are the standard records (the Publications registry), not per-brand renames of promo text:
 * promos are grouped and counted by registry id (promos.publisher_ref_id, promo_gurus) with the registry's names, the
 * promo's own text only when it has no link, and the retired promo_entity_overrides table changes nothing.
 * The database part creates its own organizations, registry and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

describe("standard records view (pure)", () => {
  const index = buildRegistryIndex({
    publishers: [
      { id: "p1", name: "Oxford House", type: "INTERNAL", domains: [], linkedOrganizationId: null },
      { id: "p2", name: "Beta Press", type: "COMPETITOR", domains: [], linkedOrganizationId: null },
      { id: "g1", name: "Big Group", type: "GROUP", domains: [], linkedOrganizationId: null },
    ],
    publications: [],
    gurus: [
      { id: "e1", name: "Alex Green", aliases: [], publisherId: "p1", publicationIds: ["x"] },
      { id: "e2", name: "Pat Lee", aliases: [], publisherId: null, publicationIds: [] },
      { id: "c1", name: "Support Sam", aliases: [], publisherId: "p1", publicationIds: [], contributorOnly: true },
    ],
  });

  it("counts promos by registry id only, once per promo", () => {
    const counts = countRegistryLinks([
      { publisherRefId: "p1", guruIds: ["e1", "e1", "e2"] },
      { publisherRefId: "p1", guruIds: ["e1"] },
      { publisherRefId: null, guruIds: [] },
    ]);
    expect(Object.fromEntries(counts.publishers)).toEqual({ p1: 2 });
    expect(Object.fromEntries(counts.gurus)).toEqual({ e1: 2, e2: 1 });
  });

  it("lists registry names with counts, most promos first; groups only with promos; never contributors", () => {
    const view = standardRecordsView(index, countRegistryLinks([{ publisherRefId: "p1", guruIds: ["e1", "c1"] }]));
    expect(view.publishers).toEqual([
      { id: "p1", name: "Oxford House", promoCount: 1 },
      { id: "p2", name: "Beta Press", promoCount: 0 },
    ]);
    expect(view.gurus).toEqual([
      { id: "e1", name: "Alex Green", publisherName: "Oxford House", promoCount: 1 },
      { id: "e2", name: "Pat Lee", publisherName: null, promoCount: 0 },
    ]);
    const withGroup = standardRecordsView(index, countRegistryLinks([{ publisherRefId: "g1", guruIds: [] }]));
    expect(withGroup.publishers[0]).toEqual({ id: "g1", name: "Big Group", promoCount: 1 });
  });
});

describe("standard records and promo names (database)", async () => {
  const { platformTx, rawPrisma, tenantDb } = await import("@pubcommand/db");
  const { clearRegistryCache } = await import("../promo-model/registry-links");
  const { loadStandardRecords } = await import("./standard-records");
  const { bestPerformers } = await import("./insights");
  const { listDirectory, parseDirectoryParams } = await import("../promo-model/directory");

  const sfx = randomBytes(4).toString("hex");
  const db = rawPrisma();
  const ids = { plan: "", org: "", other: "", brand: "", publisher: "", hidden: "", foreignHidden: "", editor: "", contributor: "", linked: "", unlinked: "", platform: "" };
  const guruIds: string[] = [];

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `sr-${sfx}`, name: "Standard records test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SR ${sfx}`, slug: `sr-${sfx}`, planId: plan.id, seatLimit: 5 } });
    const other = await db.organization.create({ data: { name: `SR other ${sfx}`, slug: `sr-o-${sfx}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "SR Brand", slug: `sr-${sfx}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id, other: other.id, brand: brand.id });
    await platformTx(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `SR House ${sfx}`, type: "INTERNAL", linkedOrganizationId: org.id } });
      // The other organization's hidden publisher: this organization never sees it.
      const foreignHidden = await tx.ispyPublisher.create({ data: { name: `SR Secret ${sfx}`, type: "INTERNAL", linkedOrganizationId: other.id, hideFromOtherOrgs: true } });
      const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `SR Letter ${sfx}`, code: `SR${sfx.toUpperCase()}` } });
      const editor = await tx.ispyGuru.create({ data: { name: `SR Editor ${sfx}`, publisherId: publisher.id } });
      const contributor = await tx.ispyGuru.create({ data: { name: `SR Helper ${sfx}`, publisherId: publisher.id } });
      await tx.$executeRaw`INSERT INTO ispy_guru_publications (guru_id, publication_id, role) VALUES (${editor.id}::uuid, ${publication.id}::uuid, 'editor'), (${contributor.id}::uuid, ${publication.id}::uuid, 'contributor')`;
      Object.assign(ids, { publisher: publisher.id, foreignHidden: foreignHidden.id, editor: editor.id, contributor: contributor.id });
      guruIds.push(editor.id, contributor.id);
    });
    const base = { organizationId: org.id, brandId: brand.id, inputType: "paste", sourceText: `Copy ${sfx}`, isBestPerformer: true };
    const t = tenantDb(org.id);
    // Linked: its old text ("Old House Name", "Old Guru") is legacy input only.
    const linked = await t.promo.create({ data: { ...base, title: `Linked ${sfx}`, publisher: "Old House Name", gurus: ["Old Guru"], publisherRefId: ids.publisher } });
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: linked.id, guruId: ids.editor } });
    const unlinked = await t.promo.create({ data: { ...base, title: `Unlinked ${sfx}`, publisher: "Legacy House", gurus: ["Legacy Guru"] } });
    // Left out of the counts: deleted. An old "Platform admins only" choice no longer hides a promo (Stephen, 2026-12-10).
    await t.promo.create({ data: { ...base, title: `Deleted ${sfx}`, publisherRefId: ids.publisher, deletedAt: new Date() } });
    ids.platform = (await t.promo.create({ data: { ...base, title: `Platform ${sfx}`, publisherRefId: ids.publisher, visibility: "platform", visibilitySource: "staff" } })).id;
    // An old per-brand rename (the retired page): it must change nothing any more.
    for (const [kind, fromName, toName] of [["publisher", "Legacy House", "Renamed House"], ["guru", "Legacy Guru", "Renamed Guru"], ["publisher", "Old House Name", "Renamed Old"]] as const) {
      await t.promoEntityOverride.create({ data: { organizationId: org.id, brandId: brand.id, kind, fromKey: fromName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), fromName, toName } });
    }
    Object.assign(ids, { linked: linked.id, unlinked: unlinked.id });
    clearRegistryCache();
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: [ids.org, ids.other] } } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: guruIds } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.foreignHidden] } } });
    });
    clearRegistryCache();
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("lists the registry records this organization may see, counted by id from its own live promos", async () => {
    const view = await loadStandardRecords(ids.org);
    const house = view.publishers.find((p) => p.id === ids.publisher);
    expect(house).toEqual({ id: ids.publisher, name: `SR House ${sfx}`, promoCount: 2 });
    expect(view.publishers.some((p) => p.id === ids.foreignHidden)).toBe(false);
    expect(view.gurus.find((g) => g.id === ids.editor)).toEqual({ id: ids.editor, name: `SR Editor ${sfx}`, publisherName: `SR House ${sfx}`, promoCount: 1 });
    expect(view.gurus.some((g) => g.id === ids.contributor)).toBe(false);
    // No record is made from promo text.
    expect(view.publishers.some((p) => /Legacy|Renamed|Old House/.test(p.name))).toBe(false);
  });

  it("a member limited to another brand counts none of these promos", async () => {
    const view = await loadStandardRecords(ids.org, { brandIds: ["00000000-0000-4000-8000-000000000000"] });
    expect(view.publishers.find((p) => p.id === ids.publisher)?.promoCount).toBe(0);
  });

  it("the console sees every registry record", async () => {
    const view = await loadStandardRecords(null);
    expect(view.publishers.some((p) => p.id === ids.foreignHidden)).toBe(true);
    expect(view.publishers.find((p) => p.id === ids.publisher)?.promoCount).toBeGreaterThanOrEqual(2);
  });

  it("the Promo Directory names promos from the registry, legacy text only without a link, and ignores old renames", async () => {
    const query = parseDirectoryParams({});
    const result = await listDirectory({ organizationId: ids.org, ...query });
    const linked = result.rows.find((r) => r.id === ids.linked)!;
    const unlinked = result.rows.find((r) => r.id === ids.unlinked)!;
    expect(linked).toMatchObject({ publisher: `SR House ${sfx}`, publisherId: ids.publisher, gurus: [`SR Editor ${sfx}`], guruIds: [ids.editor] });
    expect(unlinked).toMatchObject({ publisher: "Legacy House", publisherId: null, gurus: ["Legacy Guru"] });
    // Filtering by registry id groups by the record, not the text.
    const byPublisher = await listDirectory({ organizationId: ids.org, ...parseDirectoryParams({ pid: ids.publisher }) });
    expect(byPublisher.rows.map((r) => r.id).sort()).toEqual([ids.linked, ids.platform].sort());
    const byGuru = await listDirectory({ organizationId: ids.org, ...parseDirectoryParams({ guru: ids.editor }) });
    expect(byGuru.rows.map((r) => r.id)).toEqual([ids.linked]);
  });

  it("the best-performers gallery shows the registry publisher, never a rename", async () => {
    const gallery = await bestPerformers(ids.org, ids.brand);
    const names = Object.fromEntries(gallery.map((g) => [g.id, g.publisher]));
    expect(names[ids.linked]).toBe(`SR House ${sfx}`);
    expect(names[ids.unlinked]).toBe("Legacy House");
  });
});
