import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { cleanRestrictionName, moveRestriction, resolveRestrictions, restrictionNames, restrictionPhrase } from "../../../../../modules/editorial/restrictions";
import { ITEM_CATEGORIES, ITEM_TYPES, itemCategoryLabel, parseItemCategory, parseItemType } from "../../../../../modules/editorial/categories";

describe("content restrictions (pure)", () => {
  const list = [
    { id: "a", name: "Unlimited", sortOrder: 0, deletedAt: null },
    { id: "b", name: "Pro", sortOrder: 1, deletedAt: null },
    { id: "c", name: "Legacy", sortOrder: 2, deletedAt: new Date() },
  ];

  it("resolves names (any case) and ids, keeps a removed entry only for an item that has it, and reports unknown names", () => {
    expect(resolveRestrictions([" pro ", "a", "PRO", ""], list)).toEqual({ ids: ["b", "a"], unknown: [] });
    expect(resolveRestrictions(["Legacy", "Gold"], list)).toEqual({ ids: [], unknown: ["Legacy", "Gold"] });
    expect(resolveRestrictions(["Legacy"], list, ["c"])).toEqual({ ids: ["c"], unknown: [] });
  });

  it("names in list order, phrases and clean names", () => {
    expect(restrictionNames(["b", "a"], list)).toEqual(["Unlimited", "Pro"]);
    expect(restrictionPhrase(["Unlimited", "Pro"])).toBe("Unlimited and Pro");
    expect(restrictionPhrase(["A", "B", "C"])).toBe("A, B and C");
    expect(cleanRestrictionName("  Pro   Plus ")).toBe("Pro Plus");
    expect(moveRestriction(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveRestriction(["a", "b"], "a", -1)).toEqual(["a", "b"]);
  });

  it("Promo Launch is an item type, not a schedule category", () => {
    expect(ITEM_CATEGORIES).toEqual(["issue", "update", "livestream"]);
    expect(ITEM_TYPES).toEqual(["issue", "update", "livestream", "promo_launch"]);
    expect(parseItemType("Promo Launch")).toBe("promo_launch");
    expect(parseItemType("promo-launch")).toBe("promo_launch");
    expect(parseItemCategory("Promo Launch")).toBeNull();
    expect(itemCategoryLabel("promo_launch")).toBe("Promo Launch");
  });
});

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
// Outside a request: work scheduled for after the response is dropped (Brain teaching, calendar sync).
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/auth", () => ({ assertAgentMay: async () => undefined }));

const S = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", other: "", brand: "", brandB: "", otherBrand: "", user: "" };
let canStages = true;
vi.mock("../promo-projects/settings-context", () => ({
  calendarSettingsContext: async () => ({ organizationId: ids.org, actorId: ids.user, canStages, brands: [{ id: ids.brand, name: "A" }, { id: ids.brandB, name: "B" }] }),
  settingsBrand: (viewer: { brands: { id: string; name: string }[] }, raw: string) => {
    const brand = viewer.brands.find((b) => b.id === raw);
    return brand ? { brandId: brand.id, name: brand.name } : { brandId: null, name: "Organization default" };
  },
}));

const { restrictionAction } = await import("../promo-projects/restriction-settings-actions");
const { loadRestrictions, liveRestrictionList, issueRestrictionNames } = await import("./restrictions");
const { createIssueRecord, updateIssueRecord } = await import("./records");
const { loadPlanner } = await import("./planner");

async function act(values: Record<string, string>): Promise<URL> {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  try {
    await restrictionAction(form);
  } catch (e) {
    if (e instanceof Redirect) return new URL(e.to, "https://x.test");
    throw e;
  }
  throw new Error("no redirect");
}

function form(values: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const item of Array.isArray(v) ? v : [v]) f.append(k, item);
  return f;
}

const names = async (brandId = ids.brand) => (await liveRestrictionList(ids.org, brandId)).map((r) => r.name);

describe("content restrictions (database)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    ids.plan = (await db.plan.create({ data: { key: `cr-${S}`, name: "Content restrictions test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `Restrictions ${S}`, slug: `cr-${S}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.other = (await db.organization.create({ data: { name: `Restrictions other ${S}`, slug: `cro-${S}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Brand A", slug: `cra-${S}`, niche: "finance" } })).id;
    ids.brandB = (await db.brand.create({ data: { organizationId: ids.org, name: "Brand B", slug: `crb-${S}`, niche: "finance" } })).id;
    ids.otherBrand = (await db.brand.create({ data: { organizationId: ids.other, name: "Other", slug: `crx-${S}`, niche: "finance" } })).id;
    ids.user = (await db.user.create({ data: { email: `cr-${S}@example.com`, name: "Restrictions staff" } })).id;
    await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `CR${S}`, name: "Restricted Report", publishingSchedule: { issue: { kind: "weekdays", aheadWeeks: 2 } } } });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.other] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  it("a brand starts with Unlimited and Pro, once, and each brand has its own list", async () => {
    expect(await names()).toEqual(["Unlimited", "Pro"]);
    expect(await names()).toEqual(["Unlimited", "Pro"]);
    expect(await tenantDb(ids.org).calendarContentRestriction.count({ where: { brandId: ids.brand } })).toBe(2);
    // These brands were made without the create-time seed, so the read fell back once and logged it.
    expect(await rawPrisma().auditLog.count({ where: { organizationId: ids.org, action: "calendar.restriction.seeded", targetId: ids.brand } })).toBe(1);
    expect(await names(ids.brandB)).toEqual(["Unlimited", "Pro"]);
    const a = await loadRestrictions(ids.org, ids.brand);
    const b = await loadRestrictions(ids.org, ids.brandB);
    expect(a.map((r) => r.id).some((id) => b.some((x) => x.id === id))).toBe(false);
  });

  it("admins add, rename, reorder, remove and bring back entries, with audit rows; others are refused", async () => {
    expect((await act({ brand: ids.brand, op: "add", name: "  Free  " })).searchParams.get("notice")).toBe("Free added.");
    expect((await act({ brand: ids.brand, op: "add", name: "pro" })).searchParams.get("error")).toMatch(/already in the list/);
    expect((await act({ brand: "default", op: "add", name: "Gold" })).searchParams.get("error")).toMatch(/Pick a brand/);
    const free = (await loadRestrictions(ids.org, ids.brand)).find((r) => r.name === "Free")!;
    await act({ brand: ids.brand, op: "up", id: free.id });
    expect(await names()).toEqual(["Unlimited", "Free", "Pro"]);
    await act({ brand: ids.brand, op: "rename", id: free.id, name: "Free list" });
    expect(await names()).toEqual(["Unlimited", "Free list", "Pro"]);
    expect((await act({ brand: ids.brand, op: "remove", id: free.id })).searchParams.get("notice")).toMatch(/keep it/);
    expect(await names()).toEqual(["Unlimited", "Pro"]);
    // Removing is a soft delete; adding the name again brings the same record back.
    expect((await tenantDb(ids.org).calendarContentRestriction.findFirst({ where: { id: free.id } }))?.deletedAt).not.toBeNull();
    await act({ brand: ids.brand, op: "add", name: "free LIST" });
    expect(await names()).toEqual(["Unlimited", "Pro", "free LIST"]);
    expect(await tenantDb(ids.org).calendarContentRestriction.count({ where: { brandId: ids.brand } })).toBe(3);
    const actions = (await rawPrisma().auditLog.findMany({ where: { organizationId: ids.org, targetType: "calendar_content_restriction" }, select: { action: true } })).map((a) => a.action);
    expect(new Set(actions)).toEqual(new Set(["calendar.restriction.created", "calendar.restriction.reordered", "calendar.restriction.renamed", "calendar.restriction.removed", "calendar.restriction.restored"]));
    canStages = false;
    try {
      expect((await act({ brand: ids.brand, op: "add", name: "Sneaky" })).searchParams.get("error")).toMatch(/Only an admin/);
    } finally {
      canStages = true;
    }
    expect(await names()).not.toContain("Sneaky");
  });

  it("items store restrictions by id, keep a removed one, refuse another brand's, and read names now", async () => {
    const scope = { organizationId: ids.org, brandId: ids.brand, actorId: ids.user };
    const list = await liveRestrictionList(ids.org, ids.brand);
    const unlimited = list.find((r) => r.name === "Unlimited")!;
    const pro = list.find((r) => r.name === "Pro")!;
    const made = await createIssueRecord(scope, form({ title: "Both", publicationCode: `CR${S}`, mailDate: "2027-03-02", issueType: "issue", restrictionsField: "1", restrictionIds: [unlimited.id, pro.id] }));
    if (!made.ok) throw new Error(made.error);
    expect((await issueRestrictionNames(ids.org, [made.id])).get(made.id)).toEqual(["Unlimited", "Pro"]);
    const other = (await loadRestrictions(ids.org, ids.brandB))[0]!;
    const issue = (await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: made.id } }))!;
    expect(await updateIssueRecord(scope, issue, form({ title: "Both", publicationCode: `CR${S}`, restrictionsField: "1", restrictionIds: [other.id] }))).toMatchObject({ ok: false });
    // A save without the picker keeps them.
    expect(await updateIssueRecord(scope, issue, form({ title: "Both (edited)", publicationCode: `CR${S}` }))).toMatchObject({ ok: true });
    expect((await issueRestrictionNames(ids.org, [made.id])).get(made.id)).toEqual(["Unlimited", "Pro"]);
    // Pro is renamed and removed: the item keeps it, shows the new name, and can be saved with it still ticked.
    await act({ brand: ids.brand, op: "rename", id: pro.id, name: "Pro Members" });
    await act({ brand: ids.brand, op: "remove", id: pro.id });
    expect((await issueRestrictionNames(ids.org, [made.id])).get(made.id)).toEqual(["Unlimited", "Pro Members"]);
    expect(await updateIssueRecord(scope, issue, form({ title: "Both", publicationCode: `CR${S}`, restrictionsField: "1", restrictionIds: [unlimited.id, pro.id] }))).toMatchObject({ ok: true });
    // A new item cannot pick the removed one.
    expect(await createIssueRecord(scope, form({ title: "New", publicationCode: `CR${S}`, restrictionsField: "1", restrictionIds: [pro.id] }))).toMatchObject({ ok: false });
    await act({ brand: ids.brand, op: "restore", id: pro.id });
    expect(await names()).toContain("Pro Members");
  });

  it("restriction rows are isolated per organization (RLS) and must match the item's organization", async () => {
    const [row] = await withOrgContext(rawPrisma(), ids.org, (tx) => tx.calendarIssueRestriction.findMany({ take: 1 }));
    expect(row).toBeTruthy();
    // The test connects as a superuser (RLS does not apply to it), so check the tables are set up like the other calendar tables.
    const tables = await rawPrisma().$queryRaw<{ relname: string; rls: boolean; forced: boolean; policies: bigint }[]>`
      SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
             (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'tenant_isolation') AS policies
      FROM pg_class c WHERE c.relname IN ('calendar_content_restrictions', 'calendar_issue_restrictions') ORDER BY c.relname`;
    expect(tables.map((t) => [t.relname, t.rls, t.forced, Number(t.policies)])).toEqual([
      ["calendar_content_restrictions", true, true, 1],
      ["calendar_issue_restrictions", true, true, 1],
    ]);
    // tenantDb reads stay in their own organization.
    expect(await tenantDb(ids.other).calendarIssueRestriction.count({ where: { issueId: row!.issueId } })).toBe(0);
    expect(await tenantDb(ids.other).calendarContentRestriction.count({ where: { brandId: ids.brand } })).toBe(0);
    const foreign = (await loadRestrictions(ids.other, ids.otherBrand))[0]!;
    await expect(rawPrisma().calendarIssueRestriction.create({ data: { issueId: row!.issueId, restrictionId: foreign.id, organizationId: ids.org } })).rejects.toThrow();
  });

  it("a Publication Setup record that moves brand takes its items' restrictions along by name", async () => {
    const { moveSetupRecordToBrand } = await import("../publications/setup-record-move");
    const db = rawPrisma();
    const rec = await db.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `MV${S}`, name: "Moving Report" } });
    const unlimited = (await liveRestrictionList(ids.org, ids.brand)).find((r) => r.name === "Unlimited")!;
    const gold = await db.calendarContentRestriction.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Gold", sortOrder: 9 } });
    const item = await db.calendarIssue.create({ data: { organizationId: ids.org, brandId: ids.brand, publicationCode: `MV${S}`, title: "Moving item" } });
    await db.calendarIssueRestriction.createMany({ data: [unlimited.id, gold.id].map((restrictionId) => ({ issueId: item.id, restrictionId, organizationId: ids.org })) });
    await loadRestrictions(ids.org, ids.brandB);
    const moved = await platformTx((tx) => moveSetupRecordToBrand(tx, rec.id, ids.brandB, ids.user));
    expect(moved).toMatchObject({ ok: true });
    const links = await db.calendarIssueRestriction.findMany({ where: { issueId: item.id }, select: { restrictionId: true } });
    const entries = await db.calendarContentRestriction.findMany({ where: { id: { in: links.map((l) => l.restrictionId) } }, select: { brandId: true, name: true } });
    // Unlimited is brand B's own entry; Gold was made on brand B. The old brand's Gold stays on its list.
    expect(entries.map((e) => [e.brandId, e.name]).sort()).toEqual([[ids.brandB, "Gold"], [ids.brandB, "Unlimited"]].sort());
    expect((await names(ids.brandB)).sort()).toEqual(["Gold", "Pro", "Unlimited"]);
    expect(await db.calendarContentRestriction.count({ where: { id: gold.id } })).toBe(1);
  });

  it("a record move brings back a removed entry of the same name on the target brand, and audits what it made", async () => {
    const { moveSetupRecordToBrand } = await import("../publications/setup-record-move");
    const db = rawPrisma();
    const rec = await db.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `RV${S}`, name: "Revive Report" } });
    const silverA = await db.calendarContentRestriction.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Silver", sortOrder: 20 } });
    const bronzeA = await db.calendarContentRestriction.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Bronze", sortOrder: 21 } });
    const silverB = await db.calendarContentRestriction.create({ data: { organizationId: ids.org, brandId: ids.brandB, name: "silver", sortOrder: 20, deletedAt: new Date() } });
    const item = await db.calendarIssue.create({ data: { organizationId: ids.org, brandId: ids.brand, publicationCode: `RV${S}`, title: "Revive item" } });
    await db.calendarIssueRestriction.createMany({ data: [silverA.id, bronzeA.id].map((restrictionId) => ({ issueId: item.id, restrictionId, organizationId: ids.org })) });
    expect(await platformTx((tx) => moveSetupRecordToBrand(tx, rec.id, ids.brandB, ids.user))).toMatchObject({ ok: true });
    expect((await db.calendarContentRestriction.findUnique({ where: { id: silverB.id } }))?.deletedAt).toBeNull();
    const links = (await db.calendarIssueRestriction.findMany({ where: { issueId: item.id }, select: { restrictionId: true } })).map((l) => l.restrictionId);
    expect(links).toContain(silverB.id);
    const bronzeB = await db.calendarContentRestriction.findFirstOrThrow({ where: { brandId: ids.brandB, name: "Bronze" } });
    expect(links).toContain(bronzeB.id);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: ids.org, action: "pubsetup.publication.brand_moved", targetId: rec.id }, select: { metadata: true } });
    expect(audit.metadata).toMatchObject({ restrictionLinks: 2, restrictionsCreated: [bronzeB.id], restrictionsRevived: [silverB.id] });
  });

  it("a Promo Launch is saved (the type check allows it) and fills no planner slot", async () => {
    const scope = { organizationId: ids.org, brandId: ids.brand, actorId: ids.user };
    const made = await createIssueRecord(scope, form({ title: "Launch day", publicationCode: `CR${S}`, mailDate: "2027-03-03", issueType: "Promo Launch" }));
    if (!made.ok) throw new Error(made.error);
    expect((await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: made.id }, select: { issueType: true } }))?.issueType).toBe("promo_launch");
    await expect(rawPrisma().calendarIssue.update({ where: { id: made.id }, data: { issueType: "bonus" } })).rejects.toThrow();
    const { planner } = await loadPlanner(ids.org, ids.brand, { from: "2027-03-01", to: "2027-03-05", today: "2027-02-20" });
    // The Issue slot on the launch day stays open: the Promo Launch is not an issue.
    expect(planner.rows[0]?.cells["2027-03-03"]?.map((c) => c.kind)).toEqual(["open"]);
    expect(JSON.stringify(planner)).not.toContain("Launch day");
  });
});
