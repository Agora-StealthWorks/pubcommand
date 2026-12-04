import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

/**
 * Console → Promo model → Duplicates against the local database: the open list with both promos, merge, link as
 * version (the loser's copy becomes a version on the winner, the loser is soft-merged), not a duplicate (the pair is
 * never flagged again by planDedupe), the permission check on the server action, and the audit rows.
 * Creates its own plan, organization, brand, user, promos and flags.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
const staffRole = { role: "OPS" as string | null };
const ids = { plan: "", org: "", brand: "", user: "" };
vi.mock("@/lib/auth", () => ({
  readSession: async () => ({ user: { id: ids.user }, session: { mfaVerified: true } }),
  readStaff: async () => (staffRole.role ? { role: staffRole.role, totpConfirmedAt: new Date() } : null),
  staffReady: () => true,
}));

const { listDuplicateFlags, resolveDuplicateFlag, suggestWinner, ReviewError } = await import("./duplicate-review");
const { resolveDuplicateFlagAction } = await import("./duplicate-actions");
const { planDedupe } = await import("./dedupe");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const p: Record<string, string> = {};
const f: Record<string, string> = {};

function copy(seed: number, n = 400): string {
  let x = seed * 7919 + 13;
  const words: string[] = [];
  for (let i = 0; i < n; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    words.push(`w${(x >>> 8) % 5000}`);
  }
  return words.join(" ");
}
const near = (seed: number) => {
  const base = copy(seed).split(" ");
  return [base.join(" "), [...base.slice(0, 360), ...copy(seed * 11, 40).split(" ")].join(" ")];
};

const form = (data: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(data)) fd.set(k, v);
  return fd;
};
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Redirect) return decodeURIComponent(error.message);
    throw error;
  }
  throw new Error("expected a redirect");
}

describe("duplicate review", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `dr-${suffix}`, name: "Dup review test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `DR org ${suffix}`, slug: `dr-org-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Monument Traders Alliance", slug: `dr-b-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `dr-${suffix}@example.com`, name: "Reviewer" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    const inOrg = { organizationId: org.id, brandId: brand.id };
    const t0 = new Date("2026-02-01T00:00:00Z");
    const promo = async (key: string, title: string, sourceText: string, days: number, extra: Record<string, unknown> = {}) => {
      p[key] = (await db.promo.create({ data: { ...inOrg, title, sourceText, createdAt: new Date(t0.getTime() + days * 86_400_000), ...extra } })).id;
    };
    const flag = async (key: string, a: string, b: string, score: number) => {
      const [left, right] = p[a]! < p[b]! ? [p[a]!, p[b]!] : [p[b]!, p[a]!];
      f[key] = (await platformTx((tx) => tx.promoDuplicateFlag.create({ data: { leftPromoId: left, rightPromoId: right, leftOrgId: ids.org, rightOrgId: ids.org, rule: "near_text", score, reason: "Possible duplicate (near_text)." } }))).id;
    };

    // Merge: A1 has a creative code (suggested winner), A2 has an analysis and a file.
    const [a1, a2] = near(1);
    await promo("A1", "TPU Tweet", a1!, 5);
    await db.promoCode.create({ data: { organizationId: org.id, promoId: p.A1!, kind: "creative", code: `TPU${suffix}9`, codeKey: `TPU${suffix.toUpperCase()}9` } });
    await promo("A2", "TPU Tweet CUB version", a2!, 1);
    await db.promoAnalysis.create({ data: { organizationId: org.id, promoId: p.A2!, version: 1, model: "m", result: {} } });
    await db.promoFile.create({ data: { organizationId: org.id, promoId: p.A2!, kind: "original", filename: "cub.pdf", mimeType: "application/pdf", size: 3, data: Buffer.from("cub") } });
    await flag("merge", "A1", "A2", 0.81);

    // Link as version: B2's primary version becomes a version of B1.
    const [b1, b2] = near(2);
    await promo("B1", "PSU Launch", b1!, 1);
    await db.promoVersion.create({ data: { ...inOrg, promoId: p.B1!, label: "Primary copy", status: "live", source: "pasted", text: b1!, copyHash: `b1-${suffix}`, wordCount: 400, isPrimary: true } });
    await promo("B2", "PSU Launch Promo POST-Cub SP", b2!, 3);
    await db.promoVersion.create({ data: { ...inOrg, promoId: p.B2!, label: "Primary copy", status: "live", source: "docx", text: b2!, copyHash: `b2-${suffix}`, wordCount: 400, isPrimary: true } });
    await flag("version", "B1", "B2", 0.74);

    // Link as version with no version row: one is created from the source text.
    const [c1, c2] = near(3);
    await promo("C1", "War Whale", c1!, 1);
    await promo("C2", "War Whale LEGAL", c2!, 2);
    await flag("versionNew", "C1", "C2", 0.7);

    // Not a duplicate: never flagged again. D3/D4 are a control pair with no flag.
    const [d1, d2] = near(4);
    await promo("D1", "Gold Rush", d1!, 1);
    await promo("D2", "Gold Rush Retarget", d2!, 2);
    await flag("notDup", "D1", "D2", 0.66);
    const [d3, d4] = near(5);
    await promo("D3", "Silver Line", d3!, 1);
    await promo("D4", "Silver Line B", d4!, 2);

    // Permission refusal.
    await promo("E1", "Refused one", copy(6), 1);
    await promo("E2", "Refused two", copy(7), 2);
    await flag("refused", "E1", "E2", 0.62);
  });

  beforeEach(() => {
    staffRole.role = "OPS";
  });

  afterAll(async () => {
    const all = Object.values(p);
    await platformTx((tx) => tx.promoDuplicateFlag.deleteMany({ where: { OR: [{ leftPromoId: { in: all } }, { rightPromoId: { in: all } }] } }));
    await db.promo.updateMany({ where: { id: { in: all } }, data: { mergedIntoId: null } });
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("lists open flags with both promos side by side and a suggested winner", async () => {
    const cards = (await listDuplicateFlags()).filter((c) => Object.values(f).includes(c.id));
    expect(cards).toHaveLength(5);
    const merge = cards.find((c) => c.id === f.merge)!;
    const [left, right] = p.A1! < p.A2! ? ["A1", "A2"] : ["A2", "A1"];
    expect(merge.left!.id).toBe(p[left]);
    expect(merge.right!.id).toBe(p[right]);
    const a1 = merge.left!.id === p.A1 ? merge.left! : merge.right!;
    expect(a1).toMatchObject({ title: "TPU Tweet", organization: `DR org ${suffix}`, brand: "Monument Traders Alliance", wordCount: 400, analyses: 0, band: null });
    expect(a1.creativeCodes).toEqual([`TPU${suffix}9`]);
    expect(a1.preview.split(" ")).toHaveLength(300);
    expect(a1.previewTruncated).toBe(true);
    expect(merge).toMatchObject({ rule: "near_text", score: 0.81, scoreKind: "jaccard", status: "open", suggestedWinnerId: p.A1 });
    // The primary version's text is the preview.
    const version = cards.find((c) => c.id === f.version)!;
    const b2 = version.left!.id === p.B2 ? version.left! : version.right!;
    expect(b2.preview.startsWith(near(2)[1]!.split(" ").slice(0, 5).join(" "))).toBe(true);
    expect(suggestWinner({ id: "x", creativeCodes: [], analyses: 2, createdAt: new Date(2) }, { id: "y", creativeCodes: [], analyses: 1, createdAt: new Date(1) })).toBe("x");
    // A promo with a promo project is always the one to keep.
    expect(suggestWinner({ id: "x", creativeCodes: ["A"], analyses: 5, createdAt: new Date(1) }, { id: "y", creativeCodes: [], analyses: 0, createdAt: new Date(2), hasProject: true })).toBe("y");
    expect((await listDuplicateFlags({ show: "resolved" })).some((c) => Object.values(f).includes(c.id))).toBe(false);
  });

  it("refuses staff without Master Brain access and changes nothing", async () => {
    staffRole.role = "SUPPORT";
    const url = await redirectOf(() => resolveDuplicateFlagAction(form({ flagId: f.refused!, decision: "not_duplicate" })));
    expect(url).toContain("You do not have permission to review duplicates.");
    staffRole.role = null;
    expect(await redirectOf(() => resolveDuplicateFlagAction(form({ flagId: f.refused!, decision: "not_duplicate" })))).toContain("permission");
    const row = await platformTx((tx) => tx.promoDuplicateFlag.findUniqueOrThrow({ where: { id: f.refused! } }));
    expect(row).toMatchObject({ status: "open", reviewedById: null });
    expect(await db.platformAuditLog.count({ where: { targetId: f.refused! } })).toBe(0);
  });

  it("merges: the loser folds into the chosen winner, the flag is reviewed and audited", async () => {
    const url = await redirectOf(() => resolveDuplicateFlagAction(form({ flagId: f.merge!, decision: "merge", winnerId: p.A1!, reason: "Same tweet, CUB resend" })));
    expect(url).toContain("Merged");
    const loser = await db.promo.findUniqueOrThrow({ where: { id: p.A2! } });
    expect(loser.mergedIntoId).toBe(p.A1);
    expect(loser.deletedAt).not.toBeNull();
    expect(await db.promoAnalysis.count({ where: { promoId: p.A1! } })).toBe(1);
    expect(await db.promoFile.count({ where: { promoId: p.A1! } })).toBe(1);
    const row = await platformTx((tx) => tx.promoDuplicateFlag.findUniqueOrThrow({ where: { id: f.merge! } }));
    expect(row).toMatchObject({ status: "merged", reviewedById: ids.user, reason: "Same tweet, CUB resend" });
    expect(row.reviewedAt).not.toBeNull();
    const audit = await db.platformAuditLog.findFirstOrThrow({ where: { targetId: f.merge! } });
    expect(audit).toMatchObject({ action: "promo.duplicate_resolved", targetType: "promo_duplicate_flag", actorId: ids.user });
    expect(audit.metadata).toMatchObject({ decision: "merge", winnerId: p.A1, loserId: p.A2 });
    expect((audit.metadata as { movedIds: { analyses: string[] } }).movedIds.analyses).toHaveLength(1);
    // A second click changes nothing.
    await expect(resolveDuplicateFlag({ flagId: f.merge!, decision: "merge", winnerId: p.A1!, actorId: ids.user })).rejects.toBeInstanceOf(ReviewError);
  });

  it("links as version: the loser's primary copy becomes a labelled version on the winner and the loser is merged", async () => {
    const result = await resolveDuplicateFlag({ flagId: f.version!, decision: "version", winnerId: p.B1!, versionStatus: "retired", actorId: ids.user });
    expect(result.status).toBe("variant");
    const versions = await db.promoVersion.findMany({ where: { promoId: p.B1! }, orderBy: { createdAt: "asc" } });
    expect(versions).toHaveLength(2);
    expect(versions.filter((v) => v.isPrimary)).toHaveLength(1);
    const linked = versions.find((v) => v.id === result.versionId)!;
    expect(linked).toMatchObject({ label: "Version: PSU Launch Promo POST-Cub SP", status: "retired", isPrimary: false, text: near(2)[1], organizationId: ids.org });
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.B2! } })).mergedIntoId).toBe(p.B1);
    expect((await platformTx((tx) => tx.promoDuplicateFlag.findUniqueOrThrow({ where: { id: f.version! } }))).status).toBe("variant");
    const audit = await db.platformAuditLog.findFirstOrThrow({ where: { targetId: f.version! } });
    expect(audit.metadata).toMatchObject({ decision: "version", version: { id: result.versionId, created: false, status: "retired", previous: { promoId: p.B2, label: "Primary copy", isPrimary: true } } });

    // No version row: one is created from the uploaded text, live when chosen.
    const created = await resolveDuplicateFlag({ flagId: f.versionNew!, decision: "version", winnerId: p.C1!, versionStatus: "live", actorId: ids.user, reason: "Legal edit" });
    const v = await db.promoVersion.findUniqueOrThrow({ where: { id: created.versionId! } });
    expect(v).toMatchObject({ promoId: p.C1, label: "Version: War Whale LEGAL", status: "live", text: near(3)[1], wordCount: 400 });
    expect((await db.promo.findUniqueOrThrow({ where: { id: p.C2! } })).mergedIntoId).toBe(p.C1);
  });

  it("not a duplicate: nothing moves and planDedupe never flags the pair again", async () => {
    const before = await planDedupe({ organizationIds: [ids.org] });
    const flagged = (a: string, b: string, plan: typeof before) => plan.lines.some((l) => l.action === "flag" && [l.promoId, l.otherId].sort().join() === [p[a], p[b]].sort().join());
    expect(flagged("D3", "D4", before)).toBe(true); // control: an unflagged near pair is flagged
    expect(flagged("D1", "D2", before)).toBe(false); // the open flag already covers it

    await resolveDuplicateFlag({ flagId: f.notDup!, decision: "not_duplicate", actorId: ids.user });
    const row = await platformTx((tx) => tx.promoDuplicateFlag.findUniqueOrThrow({ where: { id: f.notDup! } }));
    expect(row).toMatchObject({ status: "not_duplicate", reviewedById: ids.user, reason: "Not a duplicate (console duplicate review)." });
    expect(await db.promo.count({ where: { id: { in: [p.D1!, p.D2!] }, mergedIntoId: null, deletedAt: null } })).toBe(2);
    expect(flagged("D1", "D2", await planDedupe({ organizationIds: [ids.org] }))).toBe(false);
    expect(await db.platformAuditLog.count({ where: { targetId: f.notDup!, action: "promo.duplicate_resolved" } })).toBe(1);

    const resolved = (await listDuplicateFlags({ show: "resolved" })).filter((c) => Object.values(f).includes(c.id));
    expect(resolved.map((c) => c.status).sort()).toEqual(["merged", "not_duplicate", "variant", "variant"]);
    expect(resolved.find((c) => c.id === f.notDup)!.reviewedBy).toBe("Reviewer");
  });
});
