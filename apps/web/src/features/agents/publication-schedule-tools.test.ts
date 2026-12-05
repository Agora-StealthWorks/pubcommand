import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "./context";

/**
 * Publication tools and the publishing schedule: create_/update_publication still accept `frequency` (kept as the old
 * note while there is no schedule, left alone once there is one), and get_/set_publishing_schedule read and write the
 * schedule through Publication Setup's own save. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { PUBLICATION_TOOLS } = await import("./publication-tools");
const tool = (name: string) => PUBLICATION_TOOLS.find((t) => t.name === name)!;

const S = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", user: "", pub: "", editor: "" };
const ctx = () =>
  ({ scope: "platform", allowAdminActions: true, level: "platform_admin", effects: ["read", "write", "delete", "admin"], agent: { id: randomUUID(), name: "Schedule agent", platform: "grok", userId: ids.user, ownerUserId: "o" } }) as unknown as AgentContext;
const run = async (name: string, args: Record<string, unknown>) => (await tool(name).run(ctx(), { organization: `ps-${S}`, brand: `ps-${S}`, ...args })).data as Record<string, unknown>;

describe("publication tools and the publishing schedule", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ps-${S}`, name: "Schedule tools test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Schedule tools ${S}`, slug: `ps-${S}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Schedule tools", slug: `ps-${S}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `ps-${S}@example.com`, name: "Schedule agent" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    const t = tenantDb(org.id);
    ids.pub = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `W${S.slice(0, 4).toUpperCase()}`, name: `Weekly ${S}`, slug: `weekly-${S}`, frequency: "Weekly" } })).id;
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `Nate ${S}`, slug: `nate-${S}` } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  const frequency = async () => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: ids.pub }, select: { frequency: true } }))?.frequency;

  it("update_publication accepts frequency without a schedule and keeps it as the note", async () => {
    const saved = await run("update_publication", { publication: ids.pub, fields: { frequency: "Every Tuesday" } });
    expect(String(saved.message)).toMatch(/note/);
    expect(await frequency()).toBe("Every Tuesday");
  });

  it("set_publishing_schedule saves through Publication Setup and get_publishing_schedule reads it", async () => {
    const set = await run("set_publishing_schedule", { publication: ids.pub, kind: "weekly", days: ["Tuesday"], holidays: "next", send_time: "11:00", writer: `Nate ${S}` });
    expect(set).toMatchObject({ schedule: "Every Tuesday" });
    expect(await frequency()).toBe("Weekly");
    const got = await run("get_publishing_schedule", { publication: ids.pub });
    expect(got).toMatchObject({
      frequency: "Weekly",
      usual_writer: `Nate ${S}`,
      schedules: { issue: { kind: "weekly", days: [2], holidays: "next", summary: "Every Tuesday", send_time_label: "11:00 a.m. ET" }, update: null, livestream: null },
    });
    await expect(run("set_publishing_schedule", { publication: ids.pub, kind: "weekly", days: [] })).rejects.toThrow(/at least one day/);
  });

  it("set_publishing_schedule takes a category: an update schedule keeps the issue one, the frequency and the writer", async () => {
    await expect(run("set_publishing_schedule", { publication: ids.pub, category: "bonus", kind: "weekdays" })).rejects.toThrow(/category/);
    const set = await run("set_publishing_schedule", { publication: ids.pub, category: "update", kind: "weekdays", holidays: "skip" });
    expect(set).toMatchObject({ category: "update", schedule: "Update · Weekdays, Mon–Fri" });
    expect(await frequency()).toBe("Weekly");
    const got = await run("get_publishing_schedule", { publication: ids.pub });
    expect(got).toMatchObject({ usual_writer: `Nate ${S}`, summary: "Weekly on Tuesday · Updates: Weekdays", schedules: { issue: { kind: "weekly" }, update: { kind: "weekdays" }, livestream: null } });
    await run("set_publishing_schedule", { publication: ids.pub, category: "update", kind: "none" });
    expect(await run("get_publishing_schedule", { publication: ids.pub })).toMatchObject({ schedules: { issue: { kind: "weekly" }, update: null } });
  });

  it("set_publishing_schedule takes daily, biweekly and an indefinite plan-ahead", async () => {
    await run("set_publishing_schedule", { publication: ids.pub, category: "livestream", kind: "biweekly", days: ["Thursday"], starts_on: "2027-01-06", ahead_weeks: "indefinite" });
    const got = await run("get_publishing_schedule", { publication: ids.pub });
    expect(got).toMatchObject({ schedules: { livestream: { kind: "biweekly", days: [4], startsOn: "2027-01-04", first_week_starting: "2027-01-04", aheadWeeks: null, summary: "Every other Thursday" } } });
    // Still every other week, no starts_on: the stored first week (the alternation) is kept, not reset to this week.
    await run("set_publishing_schedule", { publication: ids.pub, category: "livestream", kind: "biweekly", days: ["Tuesday"], ahead_weeks: 6 });
    expect(await run("get_publishing_schedule", { publication: ids.pub })).toMatchObject({ schedules: { livestream: { kind: "biweekly", days: [2], startsOn: "2027-01-04", aheadWeeks: 6 } } });
    await run("set_publishing_schedule", { publication: ids.pub, category: "livestream", kind: "daily" });
    expect(await run("get_publishing_schedule", { publication: ids.pub })).toMatchObject({ schedules: { livestream: { kind: "daily", holidays: "keep", aheadWeeks: 2, summary: "Every day" } } });
    await run("set_publishing_schedule", { publication: ids.pub, category: "livestream", kind: "none" });
  });

  it("set_publishing_schedule has two doors for organization agents: pubsetup.manage or Calendar settings", async () => {
    const subject = (grants: string[]) => ({
      userId: ids.user,
      organizationId: ids.org,
      roleId: "r",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: grants.map((permission) => ({ permission, effect: "allow", brandId: null, workspaceId: null, roleId: "r" })),
      exclusions: [],
      entitledModuleIds: ["pubsetup", "editorial", "settings"],
      permissionModules: { "pubsetup.manage": "pubsetup", "editorial.settings": "editorial", "settings.manage": "settings", "editorial.read": "editorial" },
    });
    const orgCtx = (grants: string[]) =>
      ({
        scope: "organization",
        level: "org_admin",
        effects: ["read", "write", "delete", "admin"],
        organization: { id: ids.org, slug: `ps-${S}`, name: `Schedule tools ${S}` },
        brands: [{ id: ids.brand, name: "Schedule tools", slug: `ps-${S}` }],
        agent: { id: randomUUID(), name: "Org schedule agent", platform: "grok", userId: ids.user, ownerUserId: "o" },
        subject: subject(grants),
      }) as unknown as AgentContext;
    const setTool = tool("set_publishing_schedule");
    const args = { publication: ids.pub, kind: "weekly", days: ["Thursday"], reason: "test" };

    for (const door of [["pubsetup.manage"], ["editorial.settings"], ["settings.manage"]]) {
      expect(setTool.available(orgCtx(door)), door[0]).toBe(true);
      const saved = (await setTool.run(orgCtx(door), args)).data as Record<string, unknown>;
      expect(saved, door[0]).toMatchObject({ schedule: "Every Thursday" });
    }
    expect(setTool.available(orgCtx(["editorial.read"]))).toBe(false);
    await expect(setTool.run(orgCtx(["editorial.read"]), args)).rejects.toThrow(/permission to change publishing schedules/);
    // Calendar settings does not open the rest of Publication Setup.
    await expect(tool("update_publication").run(orgCtx(["editorial.settings"]), { publication: ids.pub, fields: { tagline: "x" }, reason: "test" })).rejects.toThrow(/pubsetup.manage/);
  });

  it("set_publishing_schedule with add_to_calendar puts the slots on the Calendar; left out keeps the switch", async () => {
    const linked = () => tenantDb(ids.org).calendarIssue.findMany({ where: { schedulePublicationId: ids.pub, deletedAt: null }, select: { id: true, issueType: true, scheduleCategory: true } });
    const stored = async () => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: ids.pub }, select: { publishingSchedule: true } }))?.publishingSchedule as Record<string, { addToCalendar?: boolean }>;
    await run("set_publishing_schedule", { publication: ids.pub, kind: "weekly", days: ["Thursday"], add_to_calendar: true });
    expect((await stored()).issue?.addToCalendar).toBe(true);
    const items = await linked();
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.issueType === "issue" && i.scheduleCategory === "issue")).toBe(true);
    const audit = await tenantDb(ids.org).auditLog.findMany({ where: { action: "pubsetup.publication.schedule_calendar_on", targetId: ids.pub } });
    expect(audit.length).toBeGreaterThan(0);
    // Sent again without the switch: it stays on.
    await run("set_publishing_schedule", { publication: ids.pub, kind: "weekly", days: ["Thursday"] });
    expect((await stored()).issue?.addToCalendar).toBe(true);
    expect((await linked()).length).toBe(items.length);
    // Off: the untouched items go.
    await run("set_publishing_schedule", { publication: ids.pub, kind: "weekly", days: ["Thursday"], add_to_calendar: false });
    expect((await stored()).issue?.addToCalendar).toBe(false);
    expect(await linked()).toEqual([]);
  });

  it("once there is a schedule, frequency sent to update_publication is left alone (never an error)", async () => {
    const saved = await run("update_publication", { publication: ids.pub, fields: { frequency: "Daily", tagline: "Tuesdays" } });
    expect(String(saved.message)).toMatch(/follows the publishing schedule/);
    expect(await frequency()).toBe("Weekly");
    await expect(run("update_publication", { publication: ids.pub, fields: { nonsense: 1 } })).rejects.toThrow(/Unknown fields/);
  });
});
