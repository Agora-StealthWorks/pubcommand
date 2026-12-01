import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * Job promo-model.results-records: one promo record per creative code with results and no record, in the organization
 * and brand its pub code maps to (else the console workspace, external or internal by the publisher's type). Skips
 * codes with a record (directly or through a merge) and codes on another promo; a dry run writes nothing; a second run
 * creates nothing; never scores; audits each promo and the run. Creates its own organizations, registry and pulls.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { runResultsRecords } = await import("./results-records");
const { clearRegistryCache } = await import("./registry-links");

const sfx = randomBytes(3).toString("hex").toUpperCase();
const db = rawPrisma();
const ids = { plan: "", org: "", first: "", linked: "", calendar: "", console: "", consoleBrand: "", publisher: "", competitor: "", unknown: "", ispyBrand: "", pubLinked: "", pubPlain: "", pubCal: "", pubCompetitor: "", pubUnknown: "", guru: "", calendarPub: "" };
const pub = { linked: `RL${sfx}`, plain: `RP${sfx}`, cal: `RC${sfx}`, competitor: `RX${sfx}`, unknown: `RU${sfx}` };
const key = {
  linked: `${pub.linked}A1`, plain: `${pub.plain}B2`, cal: `${pub.cal}C3`, competitor: `${pub.competitor}D4`, unknown: `${pub.unknown}E5`, none: `RN${sfx}F6`,
  existing: `${pub.plain}G7`, merged: `${pub.plain}H8`, elsewhere: `${pub.plain}J9`, gone: `${pub.plain}K1`, notCreative: `RQZ${sfx.replace(/[0-9]/g, "Q")}`,
};
const keys = Object.values(key);
const promo = { existing: "", mergedLoser: "", mergedWinner: "", elsewhere: "", goneLoser: "", goneWinner: "" };

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `rr-${sfx}`, name: "Results records test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `Owner ${sfx}`, slug: `rr-owner-${sfx.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
  const consoleOrg = await db.organization.create({ data: { name: `Console ${sfx}`, slug: `rr-console-${sfx.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
  const brand = (organizationId: string, name: string, createdAt: Date) => db.brand.create({ data: { organizationId, name, slug: `rr-${name.toLowerCase()}-${sfx.toLowerCase()}`, niche: "finance", createdAt } });
  const first = await brand(org.id, "First", new Date("2020-01-01"));
  const linked = await brand(org.id, "Linked", new Date("2021-01-01"));
  const calendar = await brand(org.id, "Calendar", new Date("2022-01-01"));
  const consoleBrand = await brand(consoleOrg.id, "Console", new Date("2020-01-01"));
  Object.assign(ids, { plan: plan.id, org: org.id, first: first.id, linked: linked.id, calendar: calendar.id, console: consoleOrg.id, consoleBrand: consoleBrand.id });

  await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `Owner pub ${sfx}`, type: "INTERNAL", linkedOrganizationId: org.id } });
    const competitor = await tx.ispyPublisher.create({ data: { name: `Rival ${sfx}`, type: "COMPETITOR" } });
    const unknown = await tx.ispyPublisher.create({ data: { name: `Unknown ${sfx}`, type: "UNKNOWN" } });
    const ispyBrand = await tx.ispyBrand.create({ data: { publisherId: publisher.id, name: `Franchise ${sfx}`, linkedBrandId: linked.id } });
    const calendarPub = await tx.calendarPublication.create({ data: { organizationId: org.id, brandId: calendar.id, code: pub.cal, name: `Cal ${sfx}` } });
    const guru = await tx.ispyGuru.create({ data: { name: `Guru ${sfx}`, publisherId: publisher.id } });
    const pubLinked = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Linked letter ${sfx}`, code: pub.linked, brandId: ispyBrand.id, funnel: "back_end" } });
    const pubPlain = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Plain letter ${sfx}`, code: pub.plain } });
    const pubCal = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Cal letter ${sfx}`, code: pub.cal, linkedCalendarPublicationId: calendarPub.id, brandId: ispyBrand.id } });
    const pubCompetitor = await tx.ispyPublication.create({ data: { publisherId: competitor.id, name: `Rival letter ${sfx}`, code: pub.competitor } });
    const pubUnknown = await tx.ispyPublication.create({ data: { publisherId: unknown.id, name: `Unknown letter ${sfx}`, code: pub.unknown } });
    // Raw insert: the role column takes the database default (its allowed values differ between migrations).
    await tx.$executeRaw`INSERT INTO ispy_guru_publications (guru_id, publication_id, role) VALUES (${guru.id}::uuid, ${pubPlain.id}::uuid, 'editor')`;
    Object.assign(ids, {
      publisher: publisher.id, competitor: competitor.id, unknown: unknown.id, ispyBrand: ispyBrand.id, calendarPub: calendarPub.id, guru: guru.id,
      pubLinked: pubLinked.id, pubPlain: pubPlain.id, pubCal: pubCal.id, pubCompetitor: pubCompetitor.id, pubUnknown: pubUnknown.id,
    });
    for (const k of keys) {
      await tx.promoPull.create({
        data: {
          codeKey: k, creativeCode: `${k.slice(0, -2)}-${k.slice(-2)}`, bucket: "front_end", pull: 0.2, pullRank: 0.6, lists: 3,
          firstSale: new Date("2025-04-20"), mailMonth: k === key.plain ? null : new Date("2025-04-01"), windowEnd: new Date("2025-05-20"), kind: "current",
        },
      });
    }
  });
  clearRegistryCache();

  const make = async (data: Record<string, unknown>) => (await tenantDb(org.id).promo.create({ data: { organizationId: org.id, brandId: first.id, title: `RR ${sfx}`, sourceText: "Copy.", ...data } })).id;
  promo.existing = await make({ title: `RR existing ${sfx}` });
  await tenantDb(org.id).promoCode.create({ data: { organizationId: org.id, promoId: promo.existing, kind: "creative", code: key.existing, codeKey: key.existing } });
  promo.mergedWinner = await make({ title: `RR winner ${sfx}` });
  promo.mergedLoser = await make({ title: `RR loser ${sfx}`, mergedIntoId: promo.mergedWinner, deletedAt: new Date() });
  await tenantDb(org.id).promoCode.create({ data: { organizationId: org.id, promoId: promo.mergedLoser, kind: "creative", code: key.merged, codeKey: key.merged } });
  // Merged into a promo that was deleted later: the code's record is gone, and the job leaves it for a person.
  promo.goneWinner = await make({ title: `RR gone winner ${sfx}`, deletedAt: new Date() });
  promo.goneLoser = await make({ title: `RR gone loser ${sfx}`, mergedIntoId: promo.goneWinner, deletedAt: new Date() });
  await tenantDb(org.id).promoCode.create({ data: { organizationId: org.id, promoId: promo.goneLoser, kind: "creative", code: key.gone, codeKey: key.gone } });
  promo.elsewhere = await make({ title: `RR elsewhere ${sfx}`, promoCode: `X1, ${key.elsewhere}` });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPull.deleteMany({ where: { codeKey: { in: keys } } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.competitor, ids.unknown] } } });
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
  });
  clearRegistryCache();
  await db.promo.updateMany({ where: { organizationId: { in: [ids.org, ids.console] } }, data: { mergedIntoId: null } });
  await db.organization.deleteMany({ where: { id: { in: [ids.org, ids.console] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const run = (dryRun: boolean) => runResultsRecords({ dryRun, codeKeys: keys, consoleOrganizationId: ids.console });
const createdPromos = () =>
  platformTx((tx) =>
    tx.promo.findMany({
      where: { source: "results_records", organizationId: { in: [ids.org, ids.console] } },
      include: { codes: true, guruLinks: true, versions: true },
    }),
  );

describe("promo-model.results-records", () => {
  it("a dry run decides everything and writes nothing", async () => {
    const r = await run(true);
    expect(r).toMatchObject({
      dryRun: true, codes: keys.length, hasRecord: 2, followedMerges: 1, skippedMerged: 1, skippedCodeElsewhere: 1, skippedNotCreative: 1, created: 6,
      byOrganization: { [`Owner ${sfx}`]: 3 }, toConsole: { external: 1, internal: 2 }, errors: 0,
    });
    expect(r.promoIds).toEqual([]);
    expect(await createdPromos()).toEqual([]);
  });

  it("creates one promo per code in its organization and brand, with registry links and no copy", async () => {
    const r = await run(false);
    expect(r).toMatchObject({ created: 6, errors: 0, byOrganization: { [`Owner ${sfx}`]: 3 }, toConsole: { external: 1, internal: 2 } });
    const made = await createdPromos();
    expect(made).toHaveLength(6);
    const byKey = new Map(made.map((p) => [p.codes[0]!.codeKey, p]));
    // Publication's Publication Setup brand; registry brand's linked brand; else the first brand.
    expect(byKey.get(key.cal)).toMatchObject({ organizationId: ids.org, brandId: ids.calendar, ownership: "internal", publicationRefId: ids.pubCal, publisherRefId: ids.publisher });
    expect(byKey.get(key.linked)).toMatchObject({ organizationId: ids.org, brandId: ids.linked, bucket: "back_end", bucketSource: "publication" });
    const plain = byKey.get(key.plain)!;
    expect(plain).toMatchObject({ organizationId: ids.org, brandId: ids.first, title: `${pub.plain}-B2`, bucket: "front_end", bucketSource: "promo_type", promoType: "Front-end", sourceText: "" });
    // No pull mail month: the month of the first sale.
    expect(plain.mailMonth?.toISOString().slice(0, 10)).toBe("2025-04-01");
    expect(plain.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);
    expect(plain.codes).toMatchObject([{ kind: "creative", code: `${pub.plain}-B2`, source: "results_records" }]);
    // No organization: the console workspace, external for a competitor, internal otherwise.
    expect(byKey.get(key.competitor)).toMatchObject({ organizationId: ids.console, brandId: ids.consoleBrand, ownership: "external", publicationRefId: ids.pubCompetitor });
    expect(byKey.get(key.unknown)).toMatchObject({ organizationId: ids.console, ownership: "internal" });
    expect(byKey.get(key.none)).toMatchObject({ organizationId: ids.console, ownership: "internal", publicationRefId: null, title: `RN${sfx}-F6` });
    // A system job is exempt from "every new promo needs a publisher and a guru": it links what the code gives.
    expect(byKey.get(key.none)).toMatchObject({ publisherRefId: null, guruLinks: [] });
    // No versions, never scored.
    for (const p of made) {
      expect(p.versions).toEqual([]);
      expect(p.analysisStatus).toBe("NONE");
      expect(p.currentPredictionId).toBeNull();
    }
    const predictions = await platformTx((tx) => tx.promoPrediction.count({ where: { promoId: { in: made.map((p) => p.id) } } }));
    expect(predictions).toBe(0);
    // Codes with a record (directly or through a merge) and codes on another promo get no new promo.
    for (const k of [key.existing, key.merged, key.gone, key.elsewhere, key.notCreative]) expect(byKey.has(k)).toBe(false);
    // The competitor's code: the console workspace, as a market promo; its title is the code only (no copied name).
    expect(byKey.get(key.competitor)!.title).toBe(`${pub.competitor}-D4`);
  });

  it("audits each promo on its organization and the run on the platform", async () => {
    const made = await createdPromos();
    const audits = await platformTx((tx) => tx.auditLog.findMany({ where: { action: "promo.created", targetId: { in: made.map((p) => p.id) } } }));
    expect(audits).toHaveLength(6);
    for (const a of audits) {
      expect(a.targetType).toBe("promo");
      expect((a.metadata as { source?: string }).source).toBe("results_records");
      expect(a.organizationId).toBe(made.find((p) => p.id === a.targetId)!.organizationId);
    }
    const summary = await db.platformAuditLog.findFirst({ where: { action: "promo_model.results_records" }, orderBy: { createdAt: "desc" } });
    expect((summary?.metadata as { created?: number }).created).toBe(6);
  });

  it("a second run creates nothing (idempotent)", async () => {
    const r = await run(false);
    expect(r).toMatchObject({ created: 0, hasRecord: 8, skippedMerged: 1, errors: 0 });
    expect(await createdPromos()).toHaveLength(6);
  });
});

describe("the run lock", () => {
  it("a second run while one holds the lock returns busy and writes nothing", async () => {
    const holder = createPrismaClient(`${process.env.DATABASE_URL}${process.env.DATABASE_URL!.includes("?") ? "&" : "?"}connection_limit=1`);
    try {
      const [row] = await holder.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(hashtext('promo-model.results-records')) AS locked`;
      expect(row!.locked).toBe(true);
      const r = await run(false);
      expect(r).toMatchObject({ busy: true, created: 0 });
    } finally {
      await holder.$queryRaw`SELECT pg_advisory_unlock(hashtext('promo-model.results-records'))`;
      await holder.$disconnect();
    }
    // Released: the next run gets the lock.
    expect((await run(true)).busy).toBeUndefined();
  });
});
