import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Scoring is replaced by spies: the import must never call it.
vi.mock("./pipeline", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, scorePromoVersion: vi.fn(), startScoring: vi.fn() };
});

import { CopyImportBusyError, loadCopyImport, runCopyImport, type CopyImportEntry } from "./copy-import";
import { cleanForModel, scorePromoVersion, shouldAutoScore, startScoring } from "./pipeline";
import { copyHash } from "./readers/run";
import { clearRegistryCache } from "./registry-links";

/**
 * The promo-model.copy-import job against the local database: a version is added to a promo with no copy, a merged
 * promo's code reaches the surviving promo, different copy is never overwritten, a console promo is created only for a
 * code with a promo_pulls row (and not when the same copy already exists), a dry run writes nothing, a second run adds
 * nothing, and nothing is scored. Creates its own organizations, brands, promos and pulls.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { plan: "", org: "", brand: "", console: "", consoleBrand: "", publisher: "" };
const p: Record<string, string> = {};

/** Distinct, deterministic copy: `n` words drawn from a seeded generator (seeded by the run, so no other row matches). */
function copy(seed: number, n = 400): string {
  let x = (seed * 7919 + parseInt(suffix, 16)) % 2147483648;
  const words: string[] = [];
  for (let i = 0; i < n; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    words.push(`w${(x >>> 8) % 5000}`);
  }
  return words.join(" ");
}

const code = (letter: string) => `CI${letter}${S}-1`;
const key = (letter: string) => `CI${letter}${S}1`;
const entry = (letter: string, text: string, source: CopyImportEntry["source"] = "testbed_full", publisher: string | null = null): CopyImportEntry => ({ code: code(letter), codeKey: key(letter), title: `Promo ${letter}`, publisher, source, text });
const PUBLISHER = `Copy Import House ${S}`;

const TEXT = { A: copy(1), B: copy(2), C: copy(3), Cold: copy(30), D: copy(4), E: copy(5), F: copy(6), G: copy(7), H: copy(8) };
const ENTRIES = [
  entry("A", TEXT.A), // existing promo, no copy → version
  entry("B", TEXT.B), // merged promo → version on the winner
  entry("C", TEXT.C), // existing promo with other copy → skipped, listed
  entry("D", TEXT.D), // existing promo with this copy → skipped
  entry("E", TEXT.E, "promo_catalog", `the copy import house ${S}`), // no promo, pull → console promo, linked to its publisher
  entry("F", TEXT.F), // no promo, no pull → skipped
  entry("G", TEXT.G), // no promo, pull, but a live promo already has this copy → skipped
];

async function snapshot() {
  return platformTx(async (tx) => ({
    promos: await tx.promo.count({ where: { organizationId: { in: [ids.org, ids.console] } } }),
    versions: await tx.promoVersion.count({ where: { organizationId: { in: [ids.org, ids.console] } } }),
    codes: await tx.promoCode.count({ where: { organizationId: { in: [ids.org, ids.console] } } }),
    audits: await tx.platformAuditLog.count({ where: { action: "promo_model.copy_import", createdAt: { gte: started } } }),
  }));
}
const started = new Date();

describe("copy-import artifact", () => {
  it("has one entry per code, plain text and no results", () => {
    const entries = loadCopyImport();
    expect(entries.length).toBeGreaterThan(150);
    expect(new Set(entries.map((e) => e.codeKey)).size).toBe(entries.length);
    for (const e of entries) {
      expect(Object.keys(e).sort()).toEqual(["code", "codeKey", "publisher", "source", "text", "title"]);
      expect(e.codeKey).toBe(e.code.toUpperCase().replace(/[^A-Z0-9]/g, ""));
      expect(["promo_catalog", "testbed_full"]).toContain(e.source);
      expect(e.text.split(/\s+/).length).toBeGreaterThanOrEqual(300);
    }
  });
});

describe("promo-model.copy-import", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ci-${suffix}`, name: "Copy import test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `CI ${suffix}`, slug: `ci-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `ci-${suffix}`, niche: "finance" } });
    const consoleOrg = await db.organization.create({ data: { name: `CI console ${suffix}`, slug: `ci-console-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const consoleBrand = await db.brand.create({ data: { organizationId: consoleOrg.id, name: "Console", slug: `ci-c-${suffix}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, console: consoleOrg.id, consoleBrand: consoleBrand.id });
    ids.publisher = (await platformTx((tx) => tx.ispyPublisher.create({ data: { name: PUBLISHER, type: "COMPETITOR" } }))).id;
    clearRegistryCache();

    const t = tenantDb(org.id);
    const base = { organizationId: org.id, brandId: brand.id };
    const promo = async (name: string, data: Record<string, unknown> = {}, creative?: string) => {
      p[name] = (await t.promo.create({ data: { ...base, title: name, ...data } })).id;
      if (creative) await t.promoCode.create({ data: { organizationId: org.id, promoId: p[name]!, kind: "creative", code: code(creative), codeKey: key(creative) } });
    };
    await promo("A", {}, "A");
    await promo("winnerB");
    await promo("loserB", { deletedAt: new Date(), mergedIntoId: p.winnerB }, "B");
    await promo("C", {}, "C");
    await promo("D", {}, "D");
    await promo("G", { sourceText: TEXT.G });
    const version = (promoId: string, text: string) =>
      t.promoVersion.create({ data: { ...base, promoId, label: "Primary copy", status: "live", source: "docx", text, copyHash: copyHash(cleanForModel(text, { title: "x" })), wordCount: 400, isPrimary: true } });
    await version(p.C!, TEXT.Cold);
    await version(p.D!, TEXT.D);

    const pull = (letter: string) => ({ codeKey: key(letter), creativeCode: code(letter), bucket: "front_end", pull: 0.1, pullRank: 0.5, lists: 3, firstSale: new Date("2024-03-05T00:00:00Z"), mailMonth: new Date("2024-03-01T00:00:00Z"), windowEnd: new Date("2024-04-04T00:00:00Z") });
    await platformTx((tx) => tx.promoPull.createMany({ data: ["A", "E", "G", "H"].map(pull) }));
  });

  afterAll(async () => {
    // The platform audit log is append-only: its rows stay.
    await platformTx((tx) => tx.promoPull.deleteMany({ where: { codeKey: { in: ["A", "E", "G", "H"].map(key) } } }));
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.console] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx((tx) => tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } }));
    clearRegistryCache();
  });

  const run = (dryRun: boolean) => runCopyImport({ dryRun, entries: ENTRIES, consoleOrganizationId: ids.console, ownerOrganizationId: null });

  it("a dry run decides everything and writes nothing", async () => {
    const before = await snapshot();
    const r = await run(true);
    expect(r).toMatchObject({
      dryRun: true, entries: 7, matched: 4, followedMerges: 1, versionsAdded: 2, promosCreated: 1,
      skippedSameText: 1, skippedDifferentText: 1, skippedNoPull: 1, skippedDuplicateText: 1, skippedMerged: 0, skippedAmbiguous: 0, skippedCodeElsewhere: 0, errors: 0,
      differentTextCodes: [code("C")], duplicateTextCodes: [code("G")], versionIds: [], promoIds: [],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("adds versions, follows merges, creates a console promo only with a pull, and never overwrites", async () => {
    const r = await run(false);
    expect(r.errorMessages).toEqual([]);
    expect(r).toMatchObject({
      dryRun: false, matched: 4, followedMerges: 1, versionsAdded: 2, promosCreated: 1, skippedSameText: 1, skippedDifferentText: 1, skippedNoPull: 1, skippedDuplicateText: 1, errors: 0,
      bySource: { testbed_full: { versionsAdded: 2, promosCreated: 0 }, promo_catalog: { versionsAdded: 0, promosCreated: 1 } },
    });
    const t = tenantDb(ids.org);

    // A: a primary, live version, made the current copy.
    const a = (await t.promoVersion.findFirst({ where: { promoId: p.A } }))!;
    expect(a).toMatchObject({ status: "live", source: "testbed_import", isPrimary: true, label: "Primary copy", text: TEXT.A, wordCount: 400 });
    expect(a.copyHash).toBe(copyHash(cleanForModel(TEXT.A, { promoCode: null, fileName: null, title: "A" })));
    expect((await t.promo.findFirst({ where: { id: p.A } }))!.currentVersionId).toBe(a.id);

    // B: the merged promo's code reached the winner; the merged row got nothing.
    expect((await t.promoVersion.findFirst({ where: { promoId: p.winnerB } }))?.text).toBe(TEXT.B);
    expect(await t.promoVersion.count({ where: { promoId: p.loserB } })).toBe(0);

    // C and D: untouched.
    expect((await t.promoVersion.findMany({ where: { promoId: p.C } })).map((v) => v.text)).toEqual([TEXT.Cold]);
    expect(await t.promoVersion.count({ where: { promoId: p.D } })).toBe(1);

    // E: one console promo with its creative code and copy. F and G: nothing.
    const c = tenantDb(ids.console);
    const made = await c.promo.findMany({ include: { codes: true, versions: true } });
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ title: "Promo E", ownership: "internal", source: "import:promo_catalog", promoCode: code("E"), sourceText: TEXT.E, brandId: ids.consoleBrand, analysisStatus: "NONE" });
    expect(made[0]!.mailMonth?.toISOString().slice(0, 10)).toBe("2024-03-01");
    expect(made[0]!.codes.map((x) => [x.kind, x.codeKey])).toEqual([["creative", key("E")]]);
    expect(made[0]!.versions).toHaveLength(1);
    expect(made[0]!.versions[0]).toMatchObject({ source: "catalog_import", isPrimary: true, status: "live" });
    expect(made[0]!.currentVersionId).toBe(made[0]!.versions[0]!.id);
    expect(r.promoIds).toEqual([made[0]!.id]);
    // The entry's publisher text links the promo to the registry by id; the legacy text column is not written.
    expect(made[0]).toMatchObject({ publisher: null, product: null, gurus: [], publisherRefId: ids.publisher, registryLinkSource: "auto" });
    expect(await platformTx((tx) => tx.promoCode.count({ where: { codeKey: { in: [key("F"), key("G")] } } }))).toBe(0);

    // Audited once, with the counts.
    const audit = await platformTx((tx) => tx.platformAuditLog.findMany({ where: { action: "promo_model.copy_import", createdAt: { gte: started } } }));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ targetType: "job", targetId: "promo-model.copy-import" });
    expect(audit[0]!.metadata).toMatchObject({ versionsAdded: 2, promosCreated: 1, skippedNoPull: 1 });

    // Audited per row on the organization that owns the row: the new promo and its version, the added versions.
    const audits = await platformTx((tx) => tx.auditLog.findMany({ where: { organizationId: { in: [ids.org, ids.console] }, action: { in: ["promo.created", "promo_version.created"] } } }));
    const rows = audits.map((x) => [x.organizationId, x.action, x.targetType, x.targetId]);
    expect(rows).toEqual(
      expect.arrayContaining([
        [ids.console, "promo.created", "promo", made[0]!.id],
        [ids.console, "promo_version.created", "promo_version", made[0]!.versions[0]!.id],
        [ids.org, "promo_version.created", "promo_version", a.id],
      ]),
    );
    expect(audits).toHaveLength(4); // + the merged winner's version
    for (const x of audits) expect(x.metadata).toEqual({ source: "copy_import" });

    // Never scored.
    expect(scorePromoVersion).not.toHaveBeenCalled();
    expect(startScoring).not.toHaveBeenCalled();
    const ids2 = [p.A!, p.winnerB!, made[0]!.id];
    expect(await platformTx((tx) => tx.promoPrediction.count({ where: { promoId: { in: ids2 } } }))).toBe(0);
    const created = (await c.promo.findFirst({ where: { id: made[0]!.id } }))!;
    expect(shouldAutoScore(created, { analyses: 0, predictions: 0 })).toBe(false);
  });

  it("a second run adds nothing", async () => {
    const before = await snapshot();
    const r = await run(false);
    expect(r).toMatchObject({ versionsAdded: 0, promosCreated: 0, matched: 5, skippedSameText: 4, skippedDifferentText: 1, skippedNoPull: 1, skippedDuplicateText: 1, errors: 0 });
    const after = await snapshot();
    expect({ ...after, audits: 0 }).toEqual({ ...before, audits: 0 });
  });

  it("a failure in the middle of creating a promo leaves nothing half-built", async () => {
    for (const step of ["promo", "code", "version"] as const) {
      const r = await runCopyImport({
        dryRun: false, entries: [entry("H", TEXT.H)], consoleOrganizationId: ids.console, ownerOrganizationId: null,
        onStep: (s) => {
          if (s === step) throw new Error(`boom at ${s}`);
        },
      });
      expect(r).toMatchObject({ promosCreated: 0, versionsAdded: 0, errors: 1, promoIds: [], versionIds: [] });
      expect(r.errorMessages[0]).toContain(`boom at ${step}`);
      expect(await platformTx((tx) => tx.promo.count({ where: { promoCode: code("H") } }))).toBe(0);
      expect(await platformTx((tx) => tx.promoCode.count({ where: { codeKey: key("H") } }))).toBe(0);
      expect(await platformTx((tx) => tx.promoVersion.count({ where: { text: TEXT.H } }))).toBe(0);
    }
  });

  it("refuses a second run while one is running", async () => {
    await rawPrisma().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('promo-model.copy-import'))`;
      await expect(runCopyImport({ dryRun: true, entries: ENTRIES, consoleOrganizationId: ids.console, ownerOrganizationId: null })).rejects.toBeInstanceOf(CopyImportBusyError);
    });
    // Two at once: one runs, the other is refused.
    const both = await Promise.allSettled([run(true), run(true)]);
    expect(both.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    for (const x of both) if (x.status === "rejected") expect(x.reason).toBeInstanceOf(CopyImportBusyError);
    // And the lock is released afterwards.
    expect((await run(true)).dryRun).toBe(true);
  });
});
