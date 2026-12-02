import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * Promo results from Reporting (reporting-results.ts): a promo whose creative code has sales rows in Reporting gets its
 * results, Mail date and re-mailings from there (matched with spaces and punctuation ignored), the owner sees its
 * first-30-day orders and revenue and another organization never does, and the Performance import (Google Sheet) is
 * only the fallback for a promo with no Reporting rows. Creates its own organizations, registry rows, sales rows and
 * pulls (no seed data), and removes them.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { promoInsights, realWorldScores, brandPromoData } = await import("../promos/insights");
const { loadPromoModelView } = await import("./view");
const { loadSharedPromo } = await import("./shared");
const { listDirectory, NO_FILTERS } = await import("./directory");
const { orgReportsThroughReporting, suggestCreativeCodes } = await import("./reporting-results");
const { setPlatformSharing } = await import("./sharing");
const { clearRegistryCache } = await import("./registry-links");

const suffix = randomBytes(4).toString("hex");
const tag = `Rep${suffix}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerBrand: "", viewer: "", viewerBrand: "", publisher: "", publication: "" };
const promo = { unicorn: "", sheetOnly: "" };
/** The creative code exactly as Reporting writes it; the promo stores it the same way. */
const CODE = "TPU UNICORN - 1";
const KEY = "TPUUNICORN1";
const SHEET_CODE = `ZZ${suffix.toUpperCase()}-9`;
const ITEM = `TQ${suffix.toUpperCase().slice(0, 4)}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `rep-${suffix}`, name: "Reporting results test", seatLimit: 5, monthlyPriceCents: 0 } });
  const owner = await db.organization.create({ data: { name: `Oxford ${suffix}`, slug: `rep-owner-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const viewer = await db.organization.create({ data: { name: `Viewer ${suffix}`, slug: `rep-viewer-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const ownerBrand = await db.brand.create({ data: { organizationId: owner.id, name: "Monument Traders Alliance", slug: `rep-mta-${suffix}`, niche: "finance" } });
  const viewerBrand = await db.brand.create({ data: { organizationId: viewer.id, name: "View", slug: `rep-view-${suffix}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerBrand: ownerBrand.id, viewer: viewer.id, viewerBrand: viewerBrand.id });

  // The registry: the owner's publisher and its publication (pub code = Reporting's item code).
  await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `Oxford Financial ${suffix}`, type: "INTERNAL", linkedOrganizationId: owner.id } });
    const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Monument Trend Advisory ${suffix}`, code: ITEM, funnel: "front_end" } });
    Object.assign(ids, { publisher: publisher.id, publication: publication.id });
  });
  clearRegistryCache();

  const odb = tenantDb(owner.id);
  const make = async (title: string, code: string) => {
    const id = (await odb.promo.create({ data: { organizationId: owner.id, brandId: ownerBrand.id, title: `${tag} ${title}`, sourceText: "Dear Reader, the copy.", promoCode: code, bucket: "front_end", mailMonth: day("2024-12-01") } })).id;
    await odb.promoCode.create({ data: { organizationId: owner.id, promoId: id, kind: "creative", code, codeKey: code.toUpperCase().replace(/[^A-Z0-9]/g, "") } });
    return id;
  };
  promo.unicorn = await make("Unicorn", CODE);
  promo.sheetOnly = await make("Sheet only", SHEET_CODE);

  // Reporting: the first mailing in May 2025, a re-mailing in September, a recent row with no mail date. Three lists.
  const sale = (saleDate: string, vendor: string, orders: number, cents: number, mailDate: string | null, creativeCode = CODE) => ({
    saleDate: day(saleDate), affiliate: "Oxford Financial Group", itemCode: ITEM, itemName: `${ITEM} - Monument Trend Advisory`, creativeCode,
    vendor, pubType: "FRONTEND", orders, revenueCents: BigInt(cents), mailDate: mailDate ? day(mailDate) : null,
  });
  await platformTx((tx) =>
    tx.salesRecord.createMany({
      data: [
        sale("2025-08-02", "List A", 3, 14700, "2025-05-01"),
        sale("2025-08-10", "List B", 2, 9800, "2025-09-01", "tpu unicorn-1"),
        sale("2025-08-30", "List C", 1, 4900, null, "TPU UNICORN 1"),
        // After the first 30 days: not counted in the first-30-day orders and revenue.
        sale("2026-11-20", "List A", 5, 24500, null),
      ],
    }),
  );
  // The same-list pull (the nightly job's output) for the code.
  await platformTx((tx) =>
    tx.promoPull.create({ data: { codeKey: KEY, creativeCode: CODE, bucket: "front_end", pull: 0.4, pullRank: 0.8, lists: 3, firstSale: day("2025-08-02"), mailMonth: day("2025-05-01"), isRerun: true, windowEnd: day("2025-09-01"), kind: "current" } }),
  );
  // The organization's Performance import (Google Sheet): a row for each promo. Only the sheet-only promo may use it.
  for (const [promoId, code, percentile, tier] of [[promo.unicorn, CODE, 0.05, "bottom10"], [promo.sheetOnly, SHEET_CODE, 0.5, "middle"]] as const) {
    await odb.promoPerformance.create({
      data: { organizationId: owner.id, brandId: ownerBrand.id, codeKey: code.toUpperCase().replace(/[^A-Z0-9]/g, ""), promoCode: code, promoId, orders: 999, revenue: 123456, percentile, tier, computedTier: tier, cohort: "Front-end VSL", metric: "orders", tierScheme: "five" },
    });
  }
  await setPlatformSharing(true, null);
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({ where: { itemCode: ITEM } });
    await tx.promoPull.deleteMany({ where: { codeKey: KEY, creativeCode: CODE } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.publication } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.viewer] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("a promo with Reporting sales", () => {
  it("shows Reporting's results (matched ignoring spaces and punctuation), the earliest mail date and the re-mailing", async () => {
    const insights = await promoInsights(ids.owner, ids.ownerBrand, promo.unicorn);
    // The Google Sheet row is not used for a promo with Reporting rows.
    expect(insights.performance).toEqual([]);
    expect(insights.reporting).toMatchObject({
      rows: 4,
      firstSale: "2025-08-02",
      lastSale: "2026-11-20",
      mailMonths: ["2025-05", "2025-09"],
      lists: 3,
      pull: { rank: 0.8, grade: "A-", tier: "upper", lists: 3, bucket: "front_end", rerun: true },
      // The owner: first 30 days from the first sale (2 Aug – 31 Aug), not the November row.
      // All time: every sale of the codes, the November row included.
      money: { orders: 6, revenue: 294, ordersAll: 11, revenueAll: 539 },
    });
    expect(insights.reporting!.codes).toEqual(expect.arrayContaining([CODE, "tpu unicorn-1", "TPU UNICORN 1"]));

    const view = await loadPromoModelView(ids.owner, ids.ownerBrand, promo.unicorn);
    // Reporting's mail date wins over the planned month (Dec 2024).
    expect(view!.mailDate).toEqual({ value: "2025-05", source: "reporting", later: ["2025-09"] });
  });

  it("feeds the tier, real-world score and training from Reporting's pull, not the sheet", async () => {
    const real = await realWorldScores(ids.owner, ids.ownerBrand);
    expect(real.get(promo.unicorn)).toEqual({ score: 8.2, source: "results" });
    const { perfByPromo } = await brandPromoData(ids.owner, ids.ownerBrand);
    expect(perfByPromo.get(promo.unicorn)).toMatchObject({ tier: "upper", percentile: 0.8 });
  });

  it("the directory's Mail date column uses Reporting's mail date and its re-mailings", async () => {
    const result = await listDirectory({ organizationId: ids.owner, scope: "ours", filters: { ...NO_FILTERS, q: tag, org: "ours" }, sort: "mail_asc", page: 1 });
    const row = result.rows.find((r) => r.id === promo.unicorn)!;
    expect(row.mailDate).toEqual({ value: "2025-05", source: "reporting", later: ["2025-09"] });
    // No Reporting rows: the planned month, labelled as planned.
    expect(result.rows.find((r) => r.id === promo.sheetOnly)!.mailDate).toEqual({ value: "2024-12", source: "promo" });
  });

  it("another organization sees the grade, lists and dates but never orders or revenue", async () => {
    const shared = await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.unicorn);
    expect(shared).not.toBeNull();
    expect(shared!.owner).toMatchObject({ organizationId: ids.owner, organizationName: `Oxford ${suffix}` });
    // Only the grade, lists and mail dates: no money, no row count, no first or last sale.
    expect(shared!.reporting).toMatchObject({ mailMonths: ["2025-05", "2025-09"], lists: 3, pull: { grade: "A-" }, money: null, rows: null, firstSale: null, lastSale: null });
    expect(moneyLeaks(shared)).toEqual([]);
    // In the viewer's directory the promo is listed with its owner, and no money.
    const list = await listDirectory({ organizationId: ids.viewer, scope: "ours", filters: { ...NO_FILTERS, q: tag }, sort: "title", page: 1 });
    const row = list.rows.find((r) => r.id === promo.unicorn)!;
    expect(row).toMatchObject({ scope: "shared", organizationName: `Oxford ${suffix}`, mailDate: { value: "2025-05" } });
    expect(moneyLeaks(list.rows)).toEqual([]);
  });
});

describe("money follows the sales, not the code someone typed", () => {
  it("another organization that adds the owner's creative code to its own promo never sees its orders or revenue", async () => {
    const vdb = tenantDb(ids.viewer);
    const copied = (await vdb.promo.create({ data: { organizationId: ids.viewer, brandId: ids.viewerBrand, title: `${tag} Copied code`, sourceText: "Copy.", promoCode: CODE } })).id;
    await vdb.promoCode.create({ data: { organizationId: ids.viewer, promoId: copied, kind: "creative", code: CODE, codeKey: KEY } });
    const theirs = await promoInsights(ids.viewer, ids.viewerBrand, copied);
    // The code still matches Reporting (grade, lists, dates), but none of the rows are the viewer's publications' sales.
    expect(theirs.reporting).toMatchObject({ lists: 3, money: null });
    // The owner still sees its own.
    expect((await promoInsights(ids.owner, ids.ownerBrand, promo.unicorn)).reporting!.money).toEqual({ orders: 6, revenue: 294, ordersAll: 11, revenueAll: 539 });
  });
});

describe("the console sees all of Reporting", () => {
  it("a console viewer gets orders and revenue over every sales row, on its own promos and on the shared view", async () => {
    const { ensureConsoleOrganization } = await import("@/lib/console-workspace");
    const consoleId = await ensureConsoleOrganization();
    const consoleBrand = await platformTx((tx) => tx.brand.findFirstOrThrow({ where: { organizationId: consoleId }, orderBy: { createdAt: "asc" }, select: { id: true } }));
    const cdb = tenantDb(consoleId);
    const mine = (await cdb.promo.create({ data: { organizationId: consoleId, brandId: consoleBrand.id, title: `${tag} Console copy`, sourceText: "Copy.", promoCode: CODE } })).id;
    try {
      await cdb.promoCode.create({ data: { organizationId: consoleId, promoId: mine, kind: "creative", code: CODE, codeKey: KEY } });
      // No publication is linked to the console, yet it sees the money (all rows of the code, first 30 days).
      expect((await promoInsights(consoleId, consoleBrand.id, mine)).reporting!.money).toEqual({ orders: 6, revenue: 294, ordersAll: 11, revenueAll: 539 });
      const shared = await loadSharedPromo({ organizationId: consoleId, console: true }, promo.unicorn);
      expect(shared!.reporting).toMatchObject({ money: { orders: 6, revenue: 294 }, rows: 4, firstSale: "2025-08-02" });
    } finally {
      await cdb.promo.deleteMany({ where: { id: mine } });
    }
  });
});

describe("the Google Sheet fallback", () => {
  it("a promo with no Reporting rows keeps the Performance import's results", async () => {
    const insights = await promoInsights(ids.owner, ids.ownerBrand, promo.sheetOnly);
    expect(insights.reporting).toBeNull();
    expect(insights.performance.map((r) => r.promoCode)).toEqual([SHEET_CODE]);
    const real = await realWorldScores(ids.owner, ids.ownerBrand);
    expect(real.get(promo.sheetOnly)).toEqual({ score: 5.5, source: "results" });
    const { perfByPromo } = await brandPromoData(ids.owner, ids.ownerBrand);
    expect(perfByPromo.get(promo.sheetOnly)).toMatchObject({ tier: "middle" });
  });

  it("marks the Google Sheet as not needed only for organizations whose publications report through Reporting", async () => {
    expect(await orgReportsThroughReporting(ids.owner)).toBe(true);
    expect(await orgReportsThroughReporting(ids.viewer)).toBe(false);
  });
});

describe("creative code suggestions on upload", () => {
  it("lists Reporting's codes for the publication's pub code, one per code key, only for its own organization or the console", async () => {
    const own = await suggestCreativeCodes({ publicationId: ids.publication, organizationId: ids.owner, console: false });
    expect(own).toHaveLength(1);
    expect(own[0]!.toUpperCase().replace(/[^A-Z0-9]/g, "")).toBe(KEY);
    expect(await suggestCreativeCodes({ publicationId: ids.publication, organizationId: ids.viewer, console: false })).toEqual([]);
    expect(await suggestCreativeCodes({ publicationId: ids.publication, organizationId: ids.viewer, console: true })).toHaveLength(1);
  });
});

/** Any "orders" / "revenue" key, or a number equal to the seeded orders or revenue, anywhere in the value. (A text search
 * over JSON would also match random ids that happen to contain those digits.) */
function moneyLeaks(value: unknown, path = "$"): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "number") return [294, 123456, 999, 1234.56].includes(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => moneyLeaks(v, `${path}[${i}]`));
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      /^(orders|revenue|revenueCents)$/i.test(k) && v !== null ? [`${path}.${k}`] : moneyLeaks(v, `${path}.${k}`),
    );
  }
  return [];
}
