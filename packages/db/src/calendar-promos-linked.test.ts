import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { tenantDb } from "./tenant";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

/**
 * Migration 20261201270000_calendar_promos_linked: calendar promos link their publication and
 * editors to Publication Setup records by id. Seeds promos with the old text, runs the backfill
 * (the function the migration calls) and checks the links; a second run must change nothing.
 */
describe("calendar promo links backfill", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const ids = { plan: "", org: "", other: "", brand: "", brand2: "", otherBrand: "" };
  const pubs = { psu: "", sat: "" };
  const editors = { nate: "", ann: "" };
  const promos = { linked: "", ambiguous: "", missing: "", otherBrand: "", deletedPub: "", already: "" };

  const backfill = async () => (await db.$queryRaw<{ n: number }[]>`SELECT public.calendar_promos_link_records() AS n`)[0]!.n;
  const promoRows = async () =>
    db.calendarPromo.findMany({
      where: { organizationId: { in: [ids.org, ids.other] } },
      select: { id: true, calendarPublicationId: true, product: true, gurus: true, editorLinks: { select: { editorId: true, sortOrder: true } } },
    });

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    ids.plan = (await db.plan.create({ data: { key: `cpl-${suffix}`, name: "CPL", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `CPL ${suffix}`, slug: `cpl-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.other = (await db.organization.create({ data: { name: `CPL other ${suffix}`, slug: `cplo-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "B1", slug: `b1-${suffix}`, niche: "finance" } })).id;
    ids.brand2 = (await db.brand.create({ data: { organizationId: ids.org, name: "B2", slug: `b2-${suffix}`, niche: "finance" } })).id;
    ids.otherBrand = (await db.brand.create({ data: { organizationId: ids.other, name: "O", slug: `o-${suffix}`, niche: "finance" } })).id;
    const o = { organizationId: ids.org, brandId: ids.brand };

    pubs.psu = (await db.calendarPublication.create({ data: { ...o, code: "PSU", name: "Penny Stock Update" } })).id;
    // Two records whose codes differ only in case: ambiguous, never linked.
    await db.calendarPublication.create({ data: { ...o, code: "AMB", name: "Ambiguous upper" } });
    await db.calendarPublication.create({ data: { ...o, code: "amb", name: "Ambiguous lower" } });
    pubs.sat = (await db.calendarPublication.create({ data: { ...o, code: "SAT", name: "Saturday", deletedAt: new Date() } })).id;
    // Same code in another brand and another organization: never linked across them.
    await db.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand2, code: "B2X", name: "Brand two" } });
    await db.calendarPublication.create({ data: { organizationId: ids.other, brandId: ids.otherBrand, code: "PSU", name: "Other org PSU" } });

    editors.nate = (await db.pubEditor.create({ data: { ...o, name: "Nate Bear", slug: `nate-${suffix}` } })).id;
    editors.ann = (await db.pubEditor.create({ data: { ...o, name: "Ann Editor", slug: `ann-${suffix}` } })).id;
    await db.pubEditor.create({ data: { ...o, name: "Sam Lee", slug: `sam1-${suffix}` } });
    await db.pubEditor.create({ data: { ...o, name: "sam lee", slug: `sam2-${suffix}` } });
    await db.pubEditor.create({ data: { ...o, name: "Gone Editor", slug: `gone-${suffix}`, deletedAt: new Date() } });
    await db.pubEditor.create({ data: { organizationId: ids.other, brandId: ids.otherBrand, name: "Other Org", slug: `oo-${suffix}` } });

    const promo = async (name: string, data: Record<string, unknown>, where = o) => (await db.calendarPromo.create({ data: { ...where, name, ...data } })).id;
    promos.linked = await promo("Linked", { product: " psu ", gurus: ["nate bear", "Unknown Person", "ANN EDITOR", "Nate Bear"] });
    promos.ambiguous = await promo("Ambiguous", { product: "AMB", gurus: ["Sam Lee", "Gone Editor"] });
    promos.missing = await promo("Missing", { product: "ZZZ", gurus: ["Other Org"] });
    promos.otherBrand = await promo("Other brand", { product: "B2X", gurus: [] });
    promos.deletedPub = await promo("Deleted pub", { product: "SAT" });
    promos.already = await promo("Already linked", { product: "OLD", calendarPublicationId: pubs.sat });
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: [ids.org, ids.other].filter(Boolean) } } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.$disconnect();
  });

  it("links only exact, unique matches in the promo's organization and brand", async () => {
    await backfill();
    const rows = new Map((await promoRows()).map((r) => [r.id, r]));

    const linked = rows.get(promos.linked)!;
    expect(linked.calendarPublicationId).toBe(pubs.psu);
    expect(linked.product).toBe("PSU");
    expect(linked.editorLinks.map((l) => l.editorId).sort()).toEqual([editors.nate, editors.ann].sort());
    // The first position a name had sets the order.
    expect(linked.editorLinks.find((l) => l.editorId === editors.nate)!.sortOrder).toBe(0);
    expect(linked.editorLinks.find((l) => l.editorId === editors.ann)!.sortOrder).toBe(2);
    // Linked names leave the text; the unmatched one stays as legacy input.
    expect(linked.gurus).toEqual(["Unknown Person"]);

    const ambiguous = rows.get(promos.ambiguous)!;
    expect(ambiguous).toMatchObject({ calendarPublicationId: null, product: "AMB", gurus: ["Sam Lee", "Gone Editor"], editorLinks: [] });

    const missing = rows.get(promos.missing)!;
    expect(missing).toMatchObject({ calendarPublicationId: null, product: "ZZZ", gurus: ["Other Org"], editorLinks: [] });

    // B2X belongs to another brand of the same organization: not linked.
    expect(rows.get(promos.otherBrand)!.calendarPublicationId).toBeNull();
    // A deleted record is not a match.
    expect(rows.get(promos.deletedPub)!.calendarPublicationId).toBeNull();
    // An existing link is never changed.
    expect(rows.get(promos.already)).toMatchObject({ calendarPublicationId: pubs.sat, product: "OLD" });
  });

  it("changes nothing on a second run", async () => {
    const before = await promoRows();
    expect(await backfill()).toBe(0);
    const after = await promoRows();
    const norm = (rows: typeof before) => rows.map((r) => ({ ...r, editorLinks: [...r.editorLinks].sort((a, b) => a.editorId.localeCompare(b.editorId)) })).sort((a, b) => a.id.localeCompare(b.id));
    expect(norm(after)).toEqual(norm(before));
  });

  it("keeps editor links inside the organization (row-level security) and follows the records", async () => {
    expect(await tenantDb(ids.other).calendarPromoEditor.count({ where: { calendarPromoId: promos.linked } })).toBe(0);
    expect(await tenantDb(ids.org).calendarPromoEditor.count({ where: { calendarPromoId: promos.linked } })).toBe(2);
    // Renaming the record changes what the promo shows: the name is read through the id.
    await db.calendarPublication.update({ where: { id: pubs.psu }, data: { name: "Penny Stock Update Pro" } });
    const read = await tenantDb(ids.org).calendarPromo.findFirst({ where: { id: promos.linked }, select: { publication: { select: { name: true } } } });
    expect(read?.publication?.name).toBe("Penny Stock Update Pro");
    // Deleting an editor removes its link; deleting a record empties the promo's link.
    await db.pubEditor.delete({ where: { id: editors.ann } });
    await db.calendarPublication.delete({ where: { id: pubs.psu } });
    const row = (await promoRows()).find((r) => r.id === promos.linked)!;
    expect(row.calendarPublicationId).toBeNull();
    expect(row.editorLinks.map((l) => l.editorId)).toEqual([editors.nate]);
  });
});
