import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { applyDedupe, isCreativeCodeKey, isMarketPublisher, jaccard, normalizeTitle, ownerPublisher, planDedupe, planHash, resolveMergedPromo, shingles, type DedupePlan } from "./dedupe";

/**
 * One promo, one row, against the local database: console copies fold into their originals with their children,
 * an Oxford Club promo in the console moves into the owner organization with its analysis and files, a promo the owner
 * already has (same text) merges instead of moving, market promos become external, near duplicates are flagged (Jev
 * mocked) and never merged, a shared creative code with different copy is flagged (not merged), copies whose original
 * is gone and unknown publishers stay internal, performance rows and packages follow a merge, a failing core-table
 * update rolls a move back, exact duplicates inside one organization fold, and a second run changes nothing.
 * Creates its own organizations, brands and promos.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", console: "", owner: "", consoleBrand: "", oxfordClub: "", mta: "" };
const p: Record<string, string> = {};

/** Distinct, deterministic copy: `n` words drawn from a seeded generator. */
function copy(seed: number, n = 400): string {
  let x = seed * 7919 + 13;
  const words: string[] = [];
  for (let i = 0; i < n; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    words.push(`w${(x >>> 8) % 5000}`);
  }
  return words.join(" ");
}

describe("dedupe helpers", () => {
  it("normalizes titles and measures similarity", () => {
    expect(normalizeTitle("War WHALE LEGAL FINAL - Copy.docx")).toBe(normalizeTitle("War WHALE LEGAL FINAL.docx"));
    expect(ownerPublisher("Oxford Club.")).toBe(ownerPublisher("The Oxford Club"));
    expect(ownerPublisher(" MTA ")).toBe(ownerPublisher("Monument Traders Alliance"));
    expect(ownerPublisher("Paradigm Press")).toBeNull();
    expect(isMarketPublisher("the Porter & Co.")).toBe(true);
    expect(isMarketPublisher("Chaiken Analytics")).toBe(true);
    expect(isMarketPublisher("Acme Weekly")).toBe(false);
    expect(isCreativeCodeKey("TPU")).toBe(false);
    expect(isCreativeCodeKey("TBD123")).toBe(false);
    expect(isCreativeCodeKey("TPU1234")).toBe(true);
    // Real codes that only start with placeholder letters (Banyan Hill's NAJ, a random NA… code) are creative codes.
    expect(isCreativeCodeKey("NAJMONSTER251")).toBe(true);
    expect(isCreativeCodeKey("NA7031SALE1")).toBe(true);
    expect(isCreativeCodeKey("TESTA1")).toBe(true);
    expect(isCreativeCodeKey("NONE12")).toBe(false);
    expect(isCreativeCodeKey("TEST01")).toBe(false);
    const a = shingles(copy(1));
    expect(jaccard(a, shingles(copy(1)))).toBe(1);
    expect(jaccard(a, shingles(copy(2)))).toBeLessThan(0.05);
  });
});

describe("planDedupe / applyDedupe", () => {
  let plan: DedupePlan;
  const judge = vi.fn(async () => 0.83);

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `dd-${suffix}`, name: "Dedupe test", seatLimit: 5, monthlyPriceCents: 0 } });
    const consoleOrg = await db.organization.create({ data: { name: `DD console ${suffix}`, slug: `dd-console-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const owner = await db.organization.create({ data: { name: `DD owner ${suffix}`, slug: `dd-owner-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const consoleBrand = await db.brand.create({ data: { organizationId: consoleOrg.id, name: "Console", slug: `dd-c-${suffix}`, niche: "finance" } });
    const oxfordClub = await db.brand.create({ data: { organizationId: owner.id, name: "The Oxford Club", slug: `dd-oc-${suffix}`, niche: "finance" } });
    const mta = await db.brand.create({ data: { organizationId: owner.id, name: "Monument Traders Alliance", slug: `dd-mta-${suffix}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, console: consoleOrg.id, owner: owner.id, consoleBrand: consoleBrand.id, oxfordClub: oxfordClub.id, mta: mta.id });

    const inOwner = { organizationId: owner.id, brandId: mta.id };
    const inConsole = { organizationId: consoleOrg.id, brandId: consoleBrand.id };
    const t0 = new Date("2026-01-01T00:00:00Z");
    const later = (days: number) => new Date(t0.getTime() + days * 86_400_000);
    const promo = async (key: string, data: Record<string, unknown>) => {
      p[key] = (await db.promo.create({ data: { title: key, analysisStatus: "DONE", ...(data as { organizationId: string; brandId: string }) } })).id;
    };
    const file = (organizationId: string, promoId: string, filename: string, body: string) =>
      db.promoFile.create({ data: { organizationId, promoId, kind: "original", filename, mimeType: "application/pdf", size: body.length, data: Buffer.from(body) } });

    // 1. An owner promo and the console's copy of it (the copy has one analysis of its own, a version and a file).
    await promo("O1", { ...inOwner, sourceText: copy(1), createdAt: t0 });
    await db.promoCode.create({ data: { organizationId: owner.id, promoId: p.O1!, kind: "creative", code: `TPU-${suffix}`, codeKey: `TPU${suffix.toUpperCase()}` } });
    await db.promoAnalysis.create({ data: { organizationId: owner.id, promoId: p.O1!, version: 1, model: "m", result: {}, createdAt: later(1) } });
    await file(owner.id, p.O1!, "o1.pdf", "original bytes");
    await promo("C1", { ...inConsole, sourceText: copy(1), copiedFromId: p.O1, publisher: "Monument Traders Alliance", createdAt: later(2) });
    await db.promoAnalysis.create({ data: { organizationId: consoleOrg.id, promoId: p.C1!, version: 1, model: "m", result: {}, createdAt: later(1) } });
    await db.promoAnalysis.create({ data: { organizationId: consoleOrg.id, promoId: p.C1!, version: 2, model: "m", result: {}, createdAt: later(3) } });
    await db.promoVersion.create({ data: { organizationId: consoleOrg.id, brandId: consoleBrand.id, promoId: p.C1!, label: "Alt lead", source: "pasted", text: "alt", copyHash: `alt-${suffix}` } });
    await file(consoleOrg.id, p.C1!, "copy-only.pdf", "copy bytes");
    await file(consoleOrg.id, p.C1!, "o1.pdf", "original bytes");
    await file(consoleOrg.id, p.C1!, "O1.pdf", "different bytes, same name");
    await db.promoPerformance.create({ data: { organizationId: consoleOrg.id, brandId: consoleBrand.id, codeKey: `PERF${suffix.toUpperCase()}`, promoCode: `PERF-${suffix}`, promoId: p.C1! } });
    await db.promoPackage.create({ data: { organizationId: consoleOrg.id, brandId: consoleBrand.id, promoId: p.C1!, title: "Copy package" } });

    // 2. An Oxford Club promo that only the console has: it moves.
    await promo("M1", { ...inConsole, sourceText: copy(2), publisher: "  the oxford club ", createdAt: later(4) });
    await db.promoAnalysis.create({ data: { organizationId: consoleOrg.id, promoId: p.M1!, version: 1, model: "m", result: {} } });
    await file(consoleOrg.id, p.M1!, "m1.pdf", "m1 bytes");
    await db.promoTrainingExample.create({ data: { organizationId: consoleOrg.id, brandId: consoleBrand.id, kind: "order-form", niche: "finance", title: "ex", content: "x", promoId: p.M1! } });

    // 3. D2: analysed twice (console and owner), same file name and text: merged into the owner's row, code carried over.
    await promo("O2", { ...inOwner, sourceText: copy(3), filename: "PSU Wow.docx", createdAt: later(5) });
    await promo("M2", { ...inConsole, sourceText: copy(3), filename: "PSU Wow.docx", publisher: "Monument Traders Alliance", promoCode: "PSU-123", createdAt: later(6) });

    // 4. A market promo and 5. one with no publisher.
    await promo("E1", { ...inConsole, sourceText: copy(4), publisher: "Paradigm Press" });
    await promo("B1", { ...inConsole, sourceText: copy(5), publisher: " " });

    // 6. Near duplicates (85% of the copy shared): flagged, not merged.
    const base = copy(6).split(" ");
    await promo("N1", { ...inConsole, sourceText: base.join(" "), publisher: "Banyan Hill" });
    await promo("N2", { ...inConsole, sourceText: [...base.slice(0, 340), ...copy(66, 60).split(" ")].join(" "), publisher: "Banyan Hill" });

    // 8. Same creative code, different copy: the console promo moves (alias "Oxford Club.") and the pair is flagged.
    const code = `TPX${suffix.toUpperCase()}9`;
    await promo("O5", { organizationId: owner.id, brandId: oxfordClub.id, sourceText: copy(8) });
    await db.promoCode.create({ data: { organizationId: owner.id, promoId: p.O5!, kind: "creative", code, codeKey: code } });
    await promo("M3", { ...inConsole, sourceText: copy(9), publisher: "Oxford Club.", promoCode: "TPU" });
    await db.promoCode.create({ data: { organizationId: consoleOrg.id, promoId: p.M3!, kind: "creative", code, codeKey: code } });

    // 9. A copy whose original is gone and 10. an unknown publisher: both stay internal, listed.
    await promo("ORPH", { ...inConsole, sourceText: copy(11), publisher: "Paradigm Press", copiedFromId: "00000000-0000-4000-8000-000000000001" });
    await promo("UNK", { ...inConsole, sourceText: copy(12), publisher: "Acme Weekly" });

    // 11. A move whose file update fails: rolled back as a whole.
    await promo("M4", { ...inConsole, sourceText: copy(10), publisher: " MTA " });
    await db.promoAnalysis.create({ data: { organizationId: consoleOrg.id, promoId: p.M4!, version: 1, model: "m", result: {} } });
    await file(consoleOrg.id, p.M4!, `boom-${suffix}.pdf`, "boom");
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION dd_boom_${suffix}() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF OLD.filename = 'boom-${suffix}.pdf' THEN RAISE EXCEPTION 'boom'; END IF; RETURN NEW; END; $f$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER dd_boom_${suffix} BEFORE UPDATE ON promo_files FOR EACH ROW EXECUTE FUNCTION dd_boom_${suffix}()`);

    // 7. Exact duplicates inside the owner: the newer folds into the older.
    await promo("O3", { ...inOwner, sourceText: copy(7), createdAt: later(7) });
    await promo("O4", { ...inOwner, sourceText: copy(7), createdAt: later(8) });
  });

  afterAll(async () => {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dd_boom_${suffix} ON promo_files`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS dd_boom_${suffix}()`);
    const all = Object.values(p);
    await platformTx((tx) => tx.promoDuplicateFlag.deleteMany({ where: { OR: [{ leftPromoId: { in: all } }, { rightPromoId: { in: all } }] } }));
    await db.promo.updateMany({ where: { id: { in: all } }, data: { mergedIntoId: null } });
    await db.organization.deleteMany({ where: { id: { in: [ids.console, ids.owner] } } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  const options = () => ({ consoleSlug: `dd-console-${suffix}`, ownerSlug: `dd-owner-${suffix}`, organizationIds: [ids.console, ids.owner], judge });

  it("plans folds, moves, merges, flags and ownership without changing anything", async () => {
    plan = await planDedupe(options());
    const line = (action: string, key: string) => plan.lines.find((l) => l.action === action && l.promoId === p[key]);
    expect(line("fold_copy", "C1")).toMatchObject({ winnerId: p.O1, rule: "copied_from" });
    expect(line("move", "M1")).toMatchObject({ to: { orgId: ids.owner, brandId: ids.oxfordClub }, rule: "owner_publisher" });
    expect(line("merge", "M2")).toMatchObject({ winnerId: p.O2, rule: "same_text" });
    expect(line("fold_duplicate", "O4")).toMatchObject({ winnerId: p.O3, rule: "same_text" });
    expect(line("set_ownership", "E1")).toMatchObject({ ownership: "external" });
    expect(line("unknown_publisher", "B1")).toBeTruthy();
    expect(line("unknown_publisher", "UNK")).toBeTruthy();
    expect(line("orphan_copy", "ORPH")).toBeTruthy();
    expect(line("set_ownership", "ORPH")).toBeUndefined();
    expect(line("move", "M3")).toMatchObject({ to: { orgId: ids.owner, brandId: ids.oxfordClub } });
    expect(line("merge", "M3")).toBeUndefined();
    expect(line("move", "M4")).toMatchObject({ to: { orgId: ids.owner, brandId: ids.mta } });
    const near = plan.lines.find((l) => l.action === "flag" && l.rule === "near_text");
    expect(near).toMatchObject({ score: 0.83 });
    expect([near!.promoId, near!.otherId].sort()).toEqual([p.N1, p.N2].sort());
    const sameCode = plan.lines.find((l) => l.action === "flag" && l.rule === "same_code");
    expect([sameCode!.promoId, sameCode!.otherId].sort()).toEqual([p.M3, p.O5].sort());
    expect(judge).toHaveBeenCalledTimes(2);
    expect(plan.counts).toMatchObject({ fold_copy: 1, move: 3, merge: 1, fold_duplicate: 1, flag: 2, unknown_publisher: 2, orphan_copy: 1, set_ownership: 3 });
    expect(plan.hash).toBe(planHash(plan.lines));
    // Read-only.
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.M1! } })).organizationId).toBe(ids.console);
  });

  it("applies the plan", async () => {
    const result = await applyDedupe(plan, { actorId: null });
    expect(result.failed).toBe(1);
    expect(result.errors[0]).toMatch(/move .*boom/);
    expect(result.done).toMatchObject({ fold_copy: 1, move: 2, merge: 1, fold_duplicate: 1, flag: 2, set_ownership: 3 });

    // The failed move rolled back completely.
    const m4 = await db.promo.findUniqueOrThrow({ where: { id: p.M4! } });
    expect([m4.organizationId, m4.brandId, m4.ownership]).toEqual([ids.console, ids.consoleBrand, "internal"]);
    expect((await db.promoAnalysis.findFirstOrThrow({ where: { promoId: p.M4! } })).organizationId).toBe(ids.console);
    expect((await db.promoFile.findFirstOrThrow({ where: { promoId: p.M4! } })).organizationId).toBe(ids.console);

    // Copy folded: soft-deleted, its own analysis, version and file now on the original; the duplicate file stays behind.
    const c1 = await db.promo.findUniqueOrThrow({ where: { id: p.C1! } });
    expect(c1.mergedIntoId).toBe(p.O1);
    expect(c1.deletedAt).not.toBeNull();
    const o1Analyses = await db.promoAnalysis.findMany({ where: { promoId: p.O1! }, orderBy: { version: "asc" } });
    expect(o1Analyses.map((a) => [a.version, a.organizationId])).toEqual([
      [1, ids.owner],
      [2, ids.owner],
    ]);
    expect(o1Analyses[1]!.createdAt.toISOString()).toBe("2026-01-02T00:00:00.000Z"); // the original's own review stays current
    expect((await db.promoVersion.findMany({ where: { promoId: p.O1! } })).map((v) => [v.label, v.organizationId, v.brandId])).toEqual([["Alt lead", ids.owner, ids.mta]]);
    // Same content stays behind; same name with different content moves under a new name.
    // Compare as sets: database collation (CI vs local) orders "O1 (2).pdf" and "copy-only.pdf" differently.
    expect((await db.promoFile.findMany({ where: { promoId: p.O1! } })).map((f) => f.filename).sort()).toEqual(["copy-only.pdf", "o1.pdf", "O1 (2).pdf"].sort());
    expect(await db.promoFile.count({ where: { promoId: p.C1! } })).toBe(1);
    expect(result.conflicts.some((c) => c.includes(p.C1!) && c.includes("o1.pdf"))).toBe(true);
    // Performance rows and packages follow the merge.
    expect(await db.promoPerformance.findFirstOrThrow({ where: { codeKey: `PERF${suffix.toUpperCase()}` } })).toMatchObject({ promoId: p.O1, organizationId: ids.owner, brandId: ids.mta });
    expect(await db.promoPackage.findFirstOrThrow({ where: { title: "Copy package", promoId: p.O1! } })).toMatchObject({ organizationId: ids.owner, brandId: ids.mta });
    const mergeAudit = await db.platformAuditLog.findFirstOrThrow({ where: { targetId: p.C1!, action: "promo.merged" } });
    expect(mergeAudit.metadata).toMatchObject({ winnerId: p.O1, movedIds: { other: { promo_performance: expect.any(Array), promo_packages: expect.any(Array) } } });
    expect(Object.keys((mergeAudit.metadata as { versionMap: object }).versionMap)).toHaveLength(2);

    // Same creative code, different copy: moved, not merged.
    const m3 = await db.promo.findUniqueOrThrow({ where: { id: p.M3! } });
    expect([m3.organizationId, m3.brandId, m3.mergedIntoId, m3.deletedAt]).toEqual([ids.owner, ids.oxfordClub, null, null]);
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.ORPH! } })).ownership).toBe("internal");
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.UNK! } })).ownership).toBe("internal");

    // Moved with its analysis, files and training example; internal.
    const m1 = await db.promo.findUniqueOrThrow({ where: { id: p.M1! } });
    expect([m1.organizationId, m1.brandId, m1.ownership]).toEqual([ids.owner, ids.oxfordClub, "internal"]);
    expect((await db.promoAnalysis.findFirstOrThrow({ where: { promoId: p.M1! } })).organizationId).toBe(ids.owner);
    expect((await db.promoFile.findFirstOrThrow({ where: { promoId: p.M1! } })).organizationId).toBe(ids.owner);
    expect(await db.promoTrainingExample.findFirstOrThrow({ where: { promoId: p.M1! } })).toMatchObject({ organizationId: ids.owner, brandId: ids.oxfordClub });

    // D2: merged, not moved; the code came along.
    const m2 = await db.promo.findUniqueOrThrow({ where: { id: p.M2! } });
    expect([m2.organizationId, m2.mergedIntoId]).toEqual([ids.console, p.O2]);
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.O2! } })).promoCode).toBe("PSU-123");

    expect((await db.promo.findUniqueOrThrow({ where: { id: p.O4! } })).mergedIntoId).toBe(p.O3);
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.E1! } })).ownership).toBe("external");
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.B1! } })).ownership).toBe("internal");

    // Near duplicates: a flag, both promos still live.
    const flags = await platformTx((tx) => tx.promoDuplicateFlag.findMany({ where: { leftPromoId: { in: [p.N1!, p.N2!] }, rule: "near_text" } }));
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ rule: "near_text", status: "open", score: 0.83 });
    expect(await db.promo.count({ where: { id: { in: [p.N1!, p.N2!] }, deletedAt: null, mergedIntoId: null } })).toBe(2);

    // Audited.
    const audits = await db.platformAuditLog.findMany({ where: { targetId: { in: [p.C1!, p.M1!, p.E1!] } } });
    expect(audits.map((a) => a.action).sort()).toEqual(["promo.merged", "promo.moved", "promo.ownership_set"]);
  });

  it("is idempotent: the same plan again changes nothing, and a new plan has nothing left to do", async () => {
    // With the failure gone, only the move that failed is still to do.
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dd_boom_${suffix} ON promo_files`);
    const retry = await applyDedupe(plan, { actorId: null });
    expect(retry.done).toEqual({ move: 1 });
    expect(retry.failed).toBe(0);
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.M4! } })).organizationId).toBe(ids.owner);
    const again = await applyDedupe(plan, { actorId: null });
    expect(again.done).toEqual({});
    expect(again.failed).toBe(0);
    const next = await planDedupe(options());
    expect(next.lines.map((l) => l.action).sort()).toEqual(["orphan_copy", "unknown_publisher", "unknown_publisher"]);
  });

  it("resolves a merged promo's old link to the winner", async () => {
    expect(await resolveMergedPromo(p.C1!)).toEqual({ winnerId: p.O1, organizationId: ids.owner, organizationSlug: `dd-owner-${suffix}`, brandId: ids.mta });
    expect(await resolveMergedPromo(p.O1!)).toBeNull();
    expect(await resolveMergedPromo("not-a-uuid")).toBeNull();
  });
});
