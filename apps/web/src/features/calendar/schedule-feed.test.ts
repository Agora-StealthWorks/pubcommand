import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { emptySchedule, type PublishingSchedule } from "../../../../../modules/editorial/schedule";

// Outside a request: work scheduled for after the response is dropped.
vi.mock("next/server", () => ({ after: () => undefined }));

const { syncScheduleFeed, feedTitle } = await import("./schedule-feed");

/**
 * "Add to Calendar" on a publishing schedule: its slots become calendar items linked to the schedule, kept in step
 * with it. Creates everything it needs (no seed data). Dates are fixed (today passed in), so the real date does not
 * matter.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase().slice(0, 5);
const ids = { plan: "", org: "", brand: "", user: "", pub: "", rolling: "", editor: "" };
const TUE = { ...emptySchedule("weekly"), days: [2], aheadWeeks: 2, addToCalendar: true } satisfies PublishingSchedule;

const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe("schedule feed (Add to Calendar)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `sf-${suffix}`, name: "Feed test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Feed ${suffix}`, slug: `sf-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Feed", slug: `sf-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `sf-${suffix}@example.com`, name: "Feed staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    const t = tenantDb(org.id);
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: "Nate", slug: `nate-${suffix}` } })).id;
    ids.pub = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `WK${S}`, name: "Weekly Notes", slug: `wk-${suffix}`, scheduleWriterId: ids.editor } })).id;
    ids.rolling = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `RL${S}`, name: "Rolling Letter", slug: `rl-${suffix}` } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  const setSchedule = (publicationId: string, issue: PublishingSchedule) =>
    tenantDb(ids.org).calendarPublication.updateMany({ where: { id: publicationId }, data: { publishingSchedule: JSON.parse(JSON.stringify({ issue })) } });
  const live = (publicationId: string) =>
    tenantDb(ids.org).calendarIssue.findMany({
      where: { brandId: ids.brand, deletedAt: null, OR: [{ schedulePublicationId: publicationId }, { offScheduleAt: { not: null } }] },
      orderBy: { mailDate: "asc" },
      select: { id: true, title: true, status: true, writer: true, issueType: true, mailDate: true, scheduleDate: true, schedulePublicationId: true, scheduleTouchedAt: true, offScheduleAt: true },
    });
  const run = (publicationId: string, today: string) => syncScheduleFeed(ids.org, { publicationIds: [publicationId], today, actorId: ids.user });

  it("creates the slots up to the horizon, once, even when two runs meet", async () => {
    await setSchedule(ids.pub, TUE);
    // Two runs at the same moment: the slot key and the per-publication lock stop doubles.
    await Promise.all([run(ids.pub, "2027-03-01"), run(ids.pub, "2027-03-01")]);
    const items = await live(ids.pub);
    expect(items.map((i) => day(i.mailDate))).toEqual(["2027-03-02", "2027-03-09"]);
    expect(items[0]).toMatchObject({ title: feedTitle("Weekly Notes", "issue"), status: "Planned", writer: "Nate", issueType: "issue", schedulePublicationId: ids.pub, scheduleTouchedAt: null });
    expect(await run(ids.pub, "2027-03-01")).toMatchObject({ created: 0, moved: 0, removed: 0 });
    const audit = await tenantDb(ids.org).auditLog.findMany({ where: { action: "calendar.schedule_feed.synced", targetId: ids.pub } });
    expect(audit).toHaveLength(1);
  });

  it("a schedule change moves untouched items and keeps the ones a person edited", async () => {
    const [first, second] = await live(ids.pub);
    // A person edits the second one: the trigger marks it touched.
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: second!.id }, data: { title: "Big Fed preview", updatedById: ids.user } });
    await setSchedule(ids.pub, { ...TUE, days: [4] });
    expect(await run(ids.pub, "2027-03-01")).toMatchObject({ moved: 1, created: 1, unlinked: 1 });
    const items = await live(ids.pub);
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(day(byId.get(first!.id)!.mailDate)).toBe("2027-03-04");
    expect(byId.get(second!.id)).toMatchObject({ title: "Big Fed preview", schedulePublicationId: null });
    expect(byId.get(second!.id)!.offScheduleAt).not.toBeNull();
    expect(day(byId.get(second!.id)!.mailDate)).toBe("2027-03-09");
    expect(items.filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-04", "2027-03-11"]);
  });

  it("a removed item becomes a skip and is not created again", async () => {
    const thursday = (await live(ids.pub)).find((i) => day(i.scheduleDate) === "2027-03-04")!;
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: thursday.id }, data: { deletedAt: new Date(), updatedById: ids.user } });
    const skip = await tenantDb(ids.org).editorialScheduleSkip.findFirst({ where: { calendarPublicationId: ids.pub, category: "issue", skipDate: new Date("2027-03-04T00:00:00Z") } });
    expect(skip).not.toBeNull();
    expect(await run(ids.pub, "2027-03-01")).toMatchObject({ created: 0 });
    expect((await live(ids.pub)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-11"]);
  });

  it("turning Add to Calendar off removes the untouched items and keeps edited ones", async () => {
    await setSchedule(ids.pub, { ...TUE, days: [4], addToCalendar: false });
    expect(await run(ids.pub, "2027-03-01")).toMatchObject({ removed: 1 });
    const items = await live(ids.pub);
    expect(items.filter((i) => i.schedulePublicationId)).toEqual([]);
    expect(items.map((i) => i.title)).toEqual(["Big Fed preview"]);
  });

  it("Indefinite rolls one at a time: the next is created only once the last one is over", async () => {
    await setSchedule(ids.rolling, { ...TUE, aheadWeeks: null });
    await run(ids.rolling, "2027-03-01");
    expect((await live(ids.rolling)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02"]);
    await run(ids.rolling, "2027-03-02");
    expect((await live(ids.rolling)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02"]);
    // Its date has passed: the next one comes, and the past one stays as it was.
    await run(ids.rolling, "2027-03-03");
    expect((await live(ids.rolling)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02", "2027-03-09"]);
    // Removing the upcoming one skips it; the one after takes its place.
    const next = (await live(ids.rolling)).find((i) => day(i.scheduleDate) === "2027-03-09")!;
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: next.id }, data: { deletedAt: new Date(), updatedById: ids.user } });
    await run(ids.rolling, "2027-03-03");
    expect((await live(ids.rolling)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02", "2027-03-16"]);
  });
});
