import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { savePublicationSchedule } = await import("../pubsetup/schedule");
const { loadPlanner } = await import("./planner");
const { createIssueRecord } = await import("./records");

/**
 * Publishing schedules live on the Publication Setup record, and the Editorial planner reads them with the
 * brand's issues, skipped dates and live events. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase().slice(0, 5);
const ids = { plan: "", org: "", brand: "", other: "", user: "", pub: "", legacy: "", editor: "", otherEditor: "" };

function form(values: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const item of Array.isArray(v) ? v : [v]) f.append(k, item);
  return f;
}

describe("publishing schedules and the editorial planner", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ep-${suffix}`, name: "Planner test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Planner ${suffix}`, slug: `ep-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Planner", slug: `ep-${suffix}`, niche: "finance" } });
    const other = await db.brand.create({ data: { organizationId: org.id, name: "Other", slug: `ep-o-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `ep-${suffix}@example.com`, name: "Planner staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, other: other.id, user: user.id });
    const t = tenantDb(org.id);
    ids.pub = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `TD${S}`, name: "Trade of the Day", slug: `td-${suffix}`, frequency: "Daily" } })).id;
    ids.legacy = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `AL${S}`, name: "Alerts", slug: `al-${suffix}`, frequency: "As needed" } })).id;
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: "Bryan Bottarelli", slug: `bb-${suffix}` } })).id;
    ids.otherEditor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: other.id, name: "Someone Else", slug: `se-${suffix}` } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  const scope = () => ({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user });

  it("saves a schedule on the Publication Setup record; frequency follows it; the writer must be the brand's", async () => {
    expect(await savePublicationSchedule(scope(), ids.pub, form({ kind: "weekdays", holidays: "skip", aheadWeeks: "2", sendTime: "07:00", timeZone: "America/New_York", writerId: ids.otherEditor }))).toMatchObject({ ok: false });
    expect(await savePublicationSchedule(scope(), ids.pub, form({ kind: "weekly", aheadWeeks: "2" }))).toMatchObject({ ok: false });
    const saved = await savePublicationSchedule(scope(), ids.pub, form({ kind: "weekdays", holidays: "skip", aheadWeeks: "2", sendTime: "07:00", timeZone: "America/New_York", writerId: ids.editor }));
    expect(saved).toEqual({ ok: true, category: "issue", summary: "Weekdays, Mon–Fri" });
    const row = await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: ids.pub }, select: { frequency: true, publishingSchedule: true, scheduleWriterId: true } });
    expect(row).toMatchObject({ frequency: "Weekdays", scheduleWriterId: ids.editor, publishingSchedule: { issue: { kind: "weekdays", holidays: "skip", sendTime: "07:00" } } });
    const audit = await rawPrisma().auditLog.findFirst({ where: { organizationId: ids.org, action: "pubsetup.publication.schedule_updated", targetId: ids.pub } });
    expect(audit?.targetType).toBe("calendar_publication");
  });

  it("'No schedule' on a record that never had one keeps its old frequency text", async () => {
    expect(await savePublicationSchedule(scope(), ids.legacy, form({ kind: "none", note: "Alerts go out when there is a trade" }))).toMatchObject({ ok: true });
    const row = await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: ids.legacy }, select: { frequency: true } });
    expect(row?.frequency).toBe("As needed");
    // Saved again (the schedule is now stored, still with no slots): the old text stays.
    expect(await savePublicationSchedule(scope(), ids.legacy, form({ kind: "none", note: "Still as needed" }))).toMatchObject({ ok: true });
    const again = await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: ids.legacy }, select: { frequency: true, publishingSchedule: true } });
    expect(again).toMatchObject({ frequency: "As needed", publishingSchedule: { issue: { kind: "none" } } });
    // A record that had a real schedule and is set to "No schedule" loses the old schedule's word.
    const t = tenantDb(ids.org);
    const dropped = (await t.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `DR${S}`, name: "Dropped", slug: `dr-${suffix}`, frequency: "Weekly" } })).id;
    expect(await savePublicationSchedule(scope(), dropped, form({ kind: "weekly", days: "2", aheadWeeks: "2" }))).toMatchObject({ ok: true });
    expect(await savePublicationSchedule(scope(), dropped, form({ kind: "none" }))).toMatchObject({ ok: true });
    expect((await t.calendarPublication.findFirst({ where: { id: dropped }, select: { frequency: true } }))?.frequency).toBeNull();
    expect(await savePublicationSchedule({ ...scope(), brandId: ids.other }, ids.pub, form({ kind: "weekdays", aheadWeeks: "2" }))).toMatchObject({ ok: false });
  });

  it("the planner matches issues and skips to the schedule's slots and shows live events", async () => {
    const t = tenantDb(ids.org);
    const base = { organizationId: ids.org, brandId: ids.brand, publicationCode: `TD${S}` };
    await t.calendarIssue.create({ data: { ...base, title: "Why I'm selling calls", mailDate: new Date("2027-01-11T00:00:00Z"), status: "Sent" } });
    await t.calendarIssue.create({ data: { ...base, title: "Bank earnings", mailDate: new Date("2027-01-13T00:00:00Z"), status: "Scheduled" } });
    await t.calendarIssue.create({ data: { ...base, title: "Bonus: options play", mailDate: new Date("2027-01-13T00:00:00Z"), status: "Drafting" } });
    await t.calendarIssue.create({ data: { ...base, title: "Deleted", mailDate: new Date("2027-01-14T00:00:00Z"), deletedAt: new Date() } });
    await t.calendarIssue.create({ data: { ...base, brandId: ids.other, title: "Other brand", mailDate: new Date("2027-01-15T00:00:00Z") } });
    await t.editorialScheduleSkip.create({ data: { organizationId: ids.org, brandId: ids.brand, calendarPublicationId: ids.pub, skipDate: new Date("2027-01-15T00:00:00Z"), reason: "Offsite", createdById: ids.user } });
    await t.calendarEvent.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Live trading session", eventType: "Editorial event", eventDate: new Date("2027-01-12T00:00:00Z"), startTime: "13:00" } });
    await t.calendarEvent.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Sales webinar", eventType: "Sales event", eventDate: new Date("2027-01-12T00:00:00Z") } });

    const { planner, publications, writers } = await loadPlanner(ids.org, ids.brand, { from: "2027-01-11", to: "2027-01-22", today: "2027-01-11" });
    expect(publications.find((p) => p.id === ids.pub)).toMatchObject({ summary: "Weekdays, Mon–Fri", sendTime: "7:00 a.m. ET", usualWriter: "Bryan Bottarelli" });
    expect(writers).toEqual(["Bryan Bottarelli"]);
    const row = planner.rows.find((r) => r.publication.id === ids.pub)!;
    expect(row.cells["2027-01-11"]).toEqual([expect.objectContaining({ kind: "issue", status: "published" })]);
    expect(row.cells["2027-01-13"]!.map((e) => e.kind === "issue" && `${e.status}:${e.extra}`)).toEqual(["ready:false", "assigned:true"]);
    expect(row.cells["2027-01-14"]).toEqual([expect.objectContaining({ kind: "open" })]);
    expect(row.cells["2027-01-15"]).toEqual([expect.objectContaining({ kind: "skipped" })]);
    expect(row.cells["2027-01-18"]).toEqual([{ kind: "holiday", category: "issue", holiday: "Martin Luther King Jr. Day" }]);
    // The legacy publication has no schedule and no issues: no row.
    expect(planner.rows.some((r) => r.publication.id === ids.legacy)).toBe(false);
    expect(planner.counts).toMatchObject({ slots: 9, published: 1, ready: 1, assigned: 1, extra: 1, skipped: 1, holidaySkipped: 1, liveEvents: 1 });
    expect(Object.values(planner.events).flat().map((e) => e.name)).toEqual(["Live trading session"]);
  });

  it("keeps one schedule per category: an Update schedule leaves the Issue schedule, frequency and writer alone", async () => {
    const t = tenantDb(ids.org);
    const up = (await t.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `UP${S}`, name: "Profit Updates", slug: `up-${suffix}` } })).id;
    expect(await savePublicationSchedule(scope(), up, form({ category: "issue", kind: "weekly", days: "2", aheadWeeks: "4", writerId: ids.editor }))).toMatchObject({ ok: true, category: "issue" });
    expect(await savePublicationSchedule(scope(), up, form({ category: "nope", kind: "weekdays", aheadWeeks: "2" }))).toMatchObject({ ok: false });
    // No writerId in the form: the usual writer stays.
    expect(await savePublicationSchedule(scope(), up, form({ category: "update", kind: "weekdays", holidays: "skip", aheadWeeks: "2", sendTime: "15:00" }))).toEqual({ ok: true, category: "update", summary: "Update · Weekdays, Mon–Fri" });
    const row = await t.calendarPublication.findFirst({ where: { id: up }, select: { frequency: true, publishingSchedule: true, scheduleWriterId: true } });
    expect(row).toMatchObject({ frequency: "Weekly", scheduleWriterId: ids.editor, publishingSchedule: { issue: { kind: "weekly", days: [2] }, update: { kind: "weekdays", sendTime: "15:00" } } });
    const audit = await rawPrisma().auditLog.findFirst({ where: { organizationId: ids.org, action: "pubsetup.publication.schedule_updated", targetId: up }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
    expect(audit?.metadata).toMatchObject({ category: "update", kind: "weekdays" });

    // Items fill only the slot of their own type; skips are per type (an Issue and an Update skip can share a date).
    const base = { organizationId: ids.org, brandId: ids.brand, publicationCode: `UP${S}` };
    await t.calendarIssue.create({ data: { ...base, title: "Midday update", mailDate: new Date("2027-01-12T00:00:00Z"), status: "Scheduled", issueType: "update" } });
    const made = await createIssueRecord({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user }, form({ title: "Tuesday issue", publicationCode: `UP${S}`, mailDate: "2027-01-19", status: "Planned", issueType: "Issue" }));
    expect(made).toMatchObject({ ok: true });
    expect((await t.calendarIssue.findFirst({ where: { id: made.ok ? made.id : "" }, select: { issueType: true } }))?.issueType).toBe("issue");
    await t.editorialScheduleSkip.create({ data: { organizationId: ids.org, brandId: ids.brand, calendarPublicationId: up, category: "update", skipDate: new Date("2027-01-13T00:00:00Z") } });
    await t.editorialScheduleSkip.create({ data: { organizationId: ids.org, brandId: ids.brand, calendarPublicationId: up, category: "issue", skipDate: new Date("2027-01-13T00:00:00Z") } });
    await expect(t.editorialScheduleSkip.create({ data: { organizationId: ids.org, brandId: ids.brand, calendarPublicationId: up, category: "update", skipDate: new Date("2027-01-13T00:00:00Z") } })).rejects.toThrow();

    const { planner, publications } = await loadPlanner(ids.org, ids.brand, { from: "2027-01-11", to: "2027-01-15", today: "2027-01-11" });
    expect(publications.find((p) => p.id === up)).toMatchObject({ summary: "Every Tuesday", sendTimes: { update: "3:00 p.m. ET" }, others: ["Updates: Weekdays, Mon–Fri · 3:00 p.m. ET"] });
    const cells = planner.rows.find((r) => r.publication.id === up)!.cells;
    const show = (day: string) => (cells[day] ?? []).map((e) => (e.kind === "issue" ? `${e.issue.category}:${e.status}` : e.kind === "open" ? `open:${e.category}` : e.kind === "skipped" ? `skipped:${e.skip.category}` : e.kind));
    // Tuesday: the update fills the update slot; the issue slot stays open.
    expect(show("2027-01-12")).toEqual(["open:issue", "update:ready"]);
    expect(show("2027-01-13")).toEqual(["skipped:update"]);
    expect(show("2027-01-14")).toEqual(["open:update"]);

    // "Not scheduled" removes the Update schedule; the Issue one stays.
    expect(await savePublicationSchedule(scope(), up, form({ category: "update", kind: "none" }))).toMatchObject({ ok: true, summary: "Update · Not scheduled" });
    const after = await t.calendarPublication.findFirst({ where: { id: up }, select: { publishingSchedule: true } });
    expect(after?.publishingSchedule).toEqual({ issue: expect.objectContaining({ kind: "weekly" }) });
  });

  it("only takes Issue, Update or Livestream as a calendar item's type", async () => {
    const t = tenantDb(ids.org);
    const base = { organizationId: ids.org, brandId: ids.brand, publicationCode: `TD${S}`, title: "Typed" };
    expect((await t.calendarIssue.create({ data: base, select: { issueType: true } })).issueType).toBe("issue");
    await expect(t.calendarIssue.create({ data: { ...base, issueType: "Bonus" } })).rejects.toThrow();
    await expect(t.editorialScheduleSkip.create({ data: { organizationId: ids.org, brandId: ids.brand, calendarPublicationId: ids.pub, category: "bonus", skipDate: new Date("2027-03-01T00:00:00Z") } })).rejects.toThrow();
  });
});
