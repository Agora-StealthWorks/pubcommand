import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped.
vi.mock("next/server", () => ({ after: () => undefined }));

/**
 * Reporting's sales rows as evidence, against the local database (no seed data; everything is created here):
 * - publications.auto-map fills a missing pub code from the one Reporting product sold under the publication's name
 *   by its publisher, and an empty funnel from the pub types; clashes and Setup records with another code go to
 *   review; an unmatched affiliate ("Oxford Financial…") is listed, never aliased; a second run changes nothing.
 * - promo-model.results-records and promo-model.copy-import place a creative code by its sales rows (affiliate →
 *   publisher → publication → organization) before the pub-code prefix, which stays the fallback; an "AF:" affiliate
 *   with no organization goes to the console as "affiliate", a competitor as "external".
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { runAutoMap } = await import("../publications/auto-map");
const { runResultsRecords } = await import("./results-records");
const { runCopyImport } = await import("./copy-import");
const { clearRegistryCache } = await import("./registry-links");

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const C = S.slice(0, 5);
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", console: "", consoleBrand: "", cal: "", house: "", rival: "", partner: "", letter: "", coded: "", setup: "", clashA: "", clashB: "", rivalLetter: "" };

const house = `Sales House ${S}`;
const code = { letter: `N${C}`, coded: `K${C}`, setup: `W${C}`, clash: `X${C}`, rival: `V${C}`, partner: `P${C}` };
/** Creative codes and their keys. */
const creative = {
  bySales: `ZZ${C}A-1`, // sales rows: Sales House / the coded letter → the organization (no prefix would find it)
  newCode: `${code.letter}SALE-1`, // sales rows: the letter's new code
  fallback: `${code.coded}FALL-1`, // unmatched affiliate → the prefix rule (the coded letter)
  partner: `PP${C}X-1`, // AF: Partner Press (not an organization) → console, affiliate
  rival: `YY${C}R-1`, // Rival House (competitor) → console, external
  none: `QQ${C}NONE-1`, // no sales rows, no prefix → console, internal
  copy: `CC${C}COPY-1`, // copy import: sales rows → the organization
};
const keyOf = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
const resultKeys = [creative.bySales, creative.newCode, creative.fallback, creative.partner, creative.rival, creative.none].map(keyOf);

type Sale = { affiliate: string; itemCode: string; itemName: string; creativeCode: string; pubType: string; n?: number };
const sales: Sale[] = [
  { affiliate: house, itemCode: code.letter, itemName: `${code.letter} - Sales Letter ${S}`, creativeCode: creative.newCode, pubType: "FRONTEND", n: 3 },
  { affiliate: `AF: ${house}`, itemCode: code.letter, itemName: `Sales Letter ${S}`, creativeCode: creative.newCode, pubType: "BACKEND", n: 1 },
  { affiliate: house, itemCode: code.coded, itemName: `${code.coded} - Coded Letter ${S}`, creativeCode: creative.bySales, pubType: "BACKEND", n: 2 },
  { affiliate: house, itemCode: code.setup, itemName: `${code.setup} - Setup Letter ${S}`, creativeCode: "", pubType: "FRONTEND" },
  { affiliate: house, itemCode: code.clash, itemName: `${code.clash} - Clash A ${S}`, creativeCode: "", pubType: "FRONTEND" },
  { affiliate: house, itemCode: code.clash, itemName: `${code.clash} - Clash B ${S}`, creativeCode: "", pubType: "FRONTEND" },
  { affiliate: house, itemCode: `U${C}`, itemName: `U${C} - Unknown Letter ${S}`, creativeCode: "", pubType: "FRONTEND", n: 4 },
  { affiliate: `Oxford Financial ${S}`, itemCode: code.coded, itemName: `${code.coded} - Coded Letter ${S}`, creativeCode: creative.fallback, pubType: "BACKEND", n: 2 },
  { affiliate: `AF: Partner Press ${S}`, itemCode: code.partner, itemName: `${code.partner} - Partner Letter ${S}`, creativeCode: creative.partner, pubType: "FRONTEND" },
  { affiliate: `Rival House ${S}`, itemCode: `R${C}`, itemName: `R${C} - Something ${S}`, creativeCode: creative.rival, pubType: "FRONTEND" },
  { affiliate: house, itemCode: code.letter, itemName: `${code.letter} - Sales Letter ${S}`, creativeCode: creative.copy, pubType: "FRONTEND" },
];

const scope = () => ({ publisherIds: [ids.house, ids.rival, ids.partner], guruIds: [] });
const pubRow = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { code: true, funnel: true } }));

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `rm-${suffix}`, name: "Reporting map test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `Sales Org ${S}`, slug: `rm-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Sales Brand", slug: `rm-${suffix}`, niche: "finance" } });
  const consoleOrg = await db.organization.create({ data: { name: `RM console ${S}`, slug: `rm-console-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const consoleBrand = await db.brand.create({ data: { organizationId: consoleOrg.id, name: "Console", slug: `rm-c-${suffix}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, console: consoleOrg.id, consoleBrand: consoleBrand.id });
  ids.cal = (await db.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `Q${C}`, name: `Setup Letter ${S}`, slug: `rm-setup-${suffix}` } })).id;

  await platformTx(async (tx) => {
    ids.house = (await tx.ispyPublisher.create({ data: { name: house, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
    ids.rival = (await tx.ispyPublisher.create({ data: { name: `Rival House ${S}`, type: "COMPETITOR" } })).id;
    ids.partner = (await tx.ispyPublisher.create({ data: { name: `Partner Press ${S}`, type: "COMPETITOR" } })).id;
    const p = (publisherId: string, name: string, extra: Record<string, unknown> = {}) => tx.ispyPublication.create({ data: { publisherId, name, ...extra } }).then((r) => r.id);
    ids.letter = await p(ids.house, `Sales Letter ${S}`);
    ids.coded = await p(ids.house, `Coded Letter ${S}`, { code: code.coded });
    // Its Publication Setup record has another code: Reporting's code is only suggested.
    ids.setup = await p(ids.house, `Setup Letter ${S}`, { linkedCalendarPublicationId: ids.cal });
    ids.clashA = await p(ids.house, `Clash A ${S}`);
    ids.clashB = await p(ids.house, `Clash B ${S}`);
    ids.rivalLetter = await p(ids.rival, `Rival Letter ${S}`, { code: code.rival });
    await tx.salesRecord.createMany({
      data: sales.flatMap((s) => Array.from({ length: s.n ?? 1 }, () => ({ saleDate: new Date("2025-03-03"), affiliate: s.affiliate, itemCode: s.itemCode, itemName: s.itemName, creativeCode: s.creativeCode, pubType: s.pubType, orders: 1 }))),
    });
    for (const c of [...Object.values(creative)]) {
      await tx.promoPull.create({ data: { codeKey: keyOf(c), creativeCode: c, bucket: "front_end", pull: 0.1, pullRank: 0.5, lists: 2, firstSale: new Date("2025-03-03"), mailMonth: new Date("2025-03-01"), windowEnd: new Date("2025-04-02") } });
    }
  });
  clearRegistryCache();
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({ where: { itemName: { endsWith: S } } });
    await tx.promoPull.deleteMany({ where: { codeKey: { in: Object.values(creative).map(keyOf) } } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.house, ids.rival, ids.partner] } } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: { in: [ids.org, ids.console] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("publications.auto-map: Reporting products", () => {
  it("a dry run decides codes and funnels from Reporting and writes nothing", async () => {
    const r = await runAutoMap({ dryRun: true, scope: scope(), curated: [] });
    expect(r).toMatchObject({ dryRun: true, codesSet: 1, codesFromReporting: 1, codesFromLists: 0, funnelsSet: 5 });
    expect(r.plan.codes).toEqual([{ publicationId: ids.letter, publisherId: ids.house, code: code.letter, source: "reporting", salesRows: 5 }]);
    expect(await pubRow(ids.letter)).toEqual({ code: null, funnel: null });
  });

  it("fills the code and funnel, lists the rest, and a second run changes nothing", async () => {
    const r = await runAutoMap({ dryRun: false, scope: scope(), curated: [] });
    expect(r).toMatchObject({ codesSet: 1, codesFromReporting: 1, funnelsSet: 5, skippedChanged: 0 });
    // Sales Letter: 4 FRONTEND rows, 1 BACKEND → front-end. Coded Letter: BACKEND rows (matched by its code). The others
    // matched by name (Setup Letter, Clash A and B) get their funnel too: it does not depend on the code.
    expect(await pubRow(ids.letter)).toEqual({ code: code.letter, funnel: "front_end" });
    expect(await pubRow(ids.coded)).toEqual({ code: code.coded, funnel: "back_end" });
    expect(await pubRow(ids.setup)).toMatchObject({ code: null });
    const review = Object.fromEntries(r.plan.reviewPublications.map((x) => [x.publicationId, [x.reason, x.suggestion]]));
    expect(review[ids.setup]).toEqual(["setup_linked", code.setup]);
    expect(review[ids.clashA]).toEqual(["code_clash", code.clash]);
    expect(review[ids.clashB]).toEqual(["code_clash", code.clash]);
    expect(r.plan.reviewProducts.filter((x) => x.publisherId === ids.house)).toEqual([
      { affiliate: house, itemCode: `U${C}`, itemName: `U${C} - Unknown Letter ${S}`, publisherId: ids.house, reason: "no_publication", rows: 4, candidates: [] },
    ]);
    // Never an invented alias: the unmatched affiliate is listed, the publisher keeps no new alias.
    expect(r.plan.reviewAffiliates.find((a) => a.affiliate === `Oxford Financial ${S}`)).toMatchObject({ reason: "unmatched", rows: 2, products: 1 });
    expect((await platformTx((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.house }, select: { aliases: true } }))).aliases).toEqual([]);
    const audits = await platformTx((tx) => tx.platformAuditLog.findMany({ where: { targetId: { in: [ids.letter, ids.coded] }, action: { in: ["ispy.publication.code_mapped", "ispy.publication.funnel_mapped"] } }, select: { action: true, targetId: true } }));
    expect(audits.map((a) => `${a.action}:${a.targetId}`).sort()).toEqual(
      [`ispy.publication.code_mapped:${ids.letter}`, `ispy.publication.funnel_mapped:${ids.coded}`, `ispy.publication.funnel_mapped:${ids.letter}`].sort(),
    );
    const again = await runAutoMap({ dryRun: false, scope: scope(), curated: [] });
    expect(again).toMatchObject({ codesSet: 0, funnelsSet: 0, skippedChanged: 0 });
  });

  it("an alias staff add makes the affiliate match", async () => {
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.house }, data: { aliases: [`Oxford Financial ${S}`] } }));
    clearRegistryCache();
    const r = await runAutoMap({ dryRun: true, scope: scope(), curated: [] });
    expect(r.plan.reviewAffiliates.find((a) => a.affiliate === `Oxford Financial ${S}`)).toBeUndefined();
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.house }, data: { aliases: [] } }));
    clearRegistryCache();
  });
});

describe("promo-model.results-records: placed by sales rows", () => {
  it("places codes by their sales rows, with the pub-code prefix as the fallback", async () => {
    const r = await runResultsRecords({ dryRun: false, codeKeys: resultKeys, consoleOrganizationId: ids.console });
    // Every counter in the failure message, so a skipped code says why.
    expect(r, JSON.stringify({ ...r, promoIds: undefined })).toMatchObject({ created: 6, errors: 0, byOrganization: { [`Sales Org ${S}`]: 3 }, toConsole: { internal: 1, external: 1, affiliate: 1 }, byRule: { sales: 4, prefix: 1, none: 1 } });
    const made = await platformTx((tx) => tx.promo.findMany({ where: { source: "results_records", organizationId: { in: [ids.org, ids.console] } }, include: { codes: true } }));
    const byKey = new Map(made.map((p) => [p.codes[0]!.codeKey, p]));
    expect(byKey.get(keyOf(creative.bySales))).toMatchObject({ organizationId: ids.org, brandId: ids.brand, ownership: "internal", publicationRefId: ids.coded, publisherRefId: ids.house });
    expect(byKey.get(keyOf(creative.newCode))).toMatchObject({ organizationId: ids.org, publicationRefId: ids.letter });
    expect(byKey.get(keyOf(creative.fallback))).toMatchObject({ organizationId: ids.org, publicationRefId: ids.coded });
    expect(byKey.get(keyOf(creative.partner))).toMatchObject({ organizationId: ids.console, ownership: "affiliate", publisherRefId: ids.partner, publicationRefId: null });
    expect(byKey.get(keyOf(creative.rival))).toMatchObject({ organizationId: ids.console, ownership: "external", publisherRefId: ids.rival });
    expect(byKey.get(keyOf(creative.none))).toMatchObject({ organizationId: ids.console, ownership: "internal", publisherRefId: null });
  });
});

describe("promo-model.copy-import: placed by sales rows", () => {
  it("creates the new promo in the organization its sales rows name", async () => {
    const text = Array.from({ length: 400 }, (_, i) => `rm${suffix}w${(i * 7919) % 997}`).join(" ");
    const entries = [{ code: creative.copy, codeKey: keyOf(creative.copy), title: `RM copy ${S}`, publisher: null, source: "testbed_full" as const, text }];
    const dry = await runCopyImport({ dryRun: true, entries, consoleOrganizationId: ids.console, ownerOrganizationId: null });
    expect(dry).toMatchObject({ promosCreated: 1, byOrganization: { [`Sales Org ${S}`]: 1 }, byRule: { sales: 1, prefix: 0, none: 0 } });
    const r = await runCopyImport({ dryRun: false, entries, consoleOrganizationId: ids.console, ownerOrganizationId: null });
    expect(r).toMatchObject({ promosCreated: 1, errors: 0 });
    const promo = await platformTx((tx) => tx.promo.findFirstOrThrow({ where: { id: r.promoIds[0] }, select: { organizationId: true, brandId: true, ownership: true, publicationRefId: true, publisherRefId: true } }));
    expect(promo).toEqual({ organizationId: ids.org, brandId: ids.brand, ownership: "internal", publicationRefId: ids.letter, publisherRefId: ids.house });
  });
});
