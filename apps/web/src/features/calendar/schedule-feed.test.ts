import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { emptySchedule, type PublishingSchedule } from "../../../../../modules/editorial/schedule";

// Outside a request: work scheduled for after the response is dropped.
vi.mock("next/server", () => ({ after: () => undefined }));

const { syncScheduleFeed, syncScheduleFeedForAll, feedTitle } = await import("./schedule-feed");
const { addScheduleSkip, removeScheduleSkip } = await import("./schedule-skips");
const { deleteIssueRecord } = await import("./records");
const { restoreFromTrash } = await import("./trash");
const { repointPubCode } = await import("../ispy/setup-sync");
const { mergeGuruInto } = await import("../ispy/merge");
const { writeIssueRestrictions } = await import("./restrictions");
const { repointIssueRestrictions } = await import("./restriction-moves");

/**
 * Every publishing schedule is on the Calendar: its slots become calendar items linked to the schedule, kept in step
 * with it (there is no switch). Creates everything it needs (no seed data). Dates are fixed (today passed in), so the real date does not
 * matter.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase().slice(0, 5);
const ids = { plan: "", org: "", brand: "", user: "", pub: "", rolling: "", editor: "", publisher: "", guru: "", keeper: "" };
const TUE = { ...emptySchedule("weekly"), days: [2], aheadWeeks: 2 } satisfies PublishingSchedule;
/** "No schedule": it produces no slots. */
const NONE = emptySchedule("none");

const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe("schedule feed (every schedule is on the Calendar)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `sf-${suffix}`, name: "Feed test", seatLimit: 5, monthlyPriceCents: 0 } });
    // The feed runs only for organizations with the Calendar app.
    await db.planModule.create({ data: { planId: plan.id, moduleId: "editorial" } });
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
    await rawPrisma().ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.keeper].filter(Boolean) } } });
    if (ids.publisher) await rawPrisma().ispyPublisher.deleteMany({ where: { id: ids.publisher } });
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
  const scope = () => ({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user });
  const newPub = async (code: string, name: string, data: { scheduleWriterId?: string } = {}) =>
    (await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `${code}${S}`, name, slug: `${code.toLowerCase()}-${suffix}`, ...data } })).id;
  const linkedOf = async (publicationId: string) => (await live(publicationId)).filter((i) => i.schedulePublicationId === publicationId);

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

  it("a stored addToCalendar: false is ignored: the schedule is still on the Calendar", async () => {
    const pub = await newPub("OF", "Old Switch Weekly");
    await setSchedule(pub, { ...TUE, addToCalendar: false } as PublishingSchedule);
    await run(pub, "2027-03-01");
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02", "2027-03-09"]);
  });

  it("removing the schedule removes the untouched items and keeps edited ones", async () => {
    await setSchedule(ids.pub, NONE);
    expect(await run(ids.pub, "2027-03-01")).toMatchObject({ removed: 1 });
    const items = await live(ids.pub);
    expect(items.filter((i) => i.schedulePublicationId)).toEqual([]);
    expect(items.map((i) => i.title)).toEqual(["Big Fed preview"]);
  });

  it("Indefinite is a rolling window that never ends: weekly keeps 6 weeks ahead, one more as each date passes", async () => {
    await setSchedule(ids.rolling, { ...TUE, aheadWeeks: null });
    const dates = async () => (await live(ids.rolling)).filter((i) => i.schedulePublicationId).map((i) => day(i.scheduleDate));
    await run(ids.rolling, "2027-03-01");
    expect(await dates()).toEqual(["2027-03-02", "2027-03-09", "2027-03-16", "2027-03-23", "2027-03-30", "2027-04-06"]);
    // A day later the window reaches the next Tuesday: one more comes in, and the past one stays as it was.
    await run(ids.rolling, "2027-03-03");
    expect(await dates()).toEqual(["2027-03-02", "2027-03-09", "2027-03-16", "2027-03-23", "2027-03-30", "2027-04-06", "2027-04-13"]);
    // Removing one skips it; it is not created again.
    const next = (await live(ids.rolling)).find((i) => day(i.scheduleDate) === "2027-03-09")!;
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: next.id }, data: { deletedAt: new Date(), updatedById: ids.user } });
    await run(ids.rolling, "2027-03-03");
    expect(await dates()).toEqual(["2027-03-02", "2027-03-16", "2027-03-23", "2027-03-30", "2027-04-06", "2027-04-13"]);
  });

  it("Indefinite weekdays (Trade of the Day) puts every weekday of the next 2 weeks on the Calendar", async () => {
    const pub = await newPub("TD", "Trade of the Day");
    await setSchedule(pub, { ...emptySchedule("weekdays"), aheadWeeks: null });
    await run(pub, "2027-03-01");
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).toEqual([
      "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05",
      "2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11", "2027-03-12",
    ]);
    await run(pub, "2027-03-02");
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate)).slice(-1)).toEqual(["2027-03-15"]);
  });

  it("fixed 12 weeks → Indefinite: an edited item on a send day past the shorter window stays linked", async () => {
    const pub = await newPub("TW", "Twelve Weeks");
    await setSchedule(pub, { ...TUE, aheadWeeks: 12 });
    await run(pub, "2027-03-01");
    expect(await linkedOf(pub)).toHaveLength(12);
    const far = (await linkedOf(pub)).find((i) => day(i.scheduleDate) === "2027-05-04")!;
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: far.id }, data: { title: "May deep dive", updatedById: ids.user } });
    // Indefinite weekly keeps 6 weeks ahead (to 2027-04-11): the untouched items past it go, the edited one stays.
    await setSchedule(pub, { ...TUE, aheadWeeks: null });
    await run(pub, "2027-03-01");
    const row = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: far.id }, select: { schedulePublicationId: true, offScheduleAt: true, deletedAt: true } });
    expect(row).toMatchObject({ schedulePublicationId: pub, offScheduleAt: null, deletedAt: null });
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02", "2027-03-09", "2027-03-16", "2027-03-23", "2027-03-30", "2027-04-06", "2027-05-04"]);
  });

  it("the daily run keeps going when one organization fails, skips organizations without the Calendar, and a second run creates nothing", async () => {
    const db = rawPrisma();
    const bare = await db.plan.create({ data: { key: `sf-bare-${suffix}`, name: "Feed test (no Calendar)", seatLimit: 5, monthlyPriceCents: 0 } });
    const failing = await db.organization.create({ data: { name: `Feed failing ${suffix}`, slug: `sf-fail-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const noCalendar = await db.organization.create({ data: { name: `Feed bare ${suffix}`, slug: `sf-bare-${suffix}`, planId: bare.id, seatLimit: 5 } });
    try {
      const pub = await newPub("AL", "All Orgs Weekly");
      await setSchedule(pub, TUE);
      const seen: string[] = [];
      const sync: typeof syncScheduleFeed = (organizationId, options) => {
        seen.push(organizationId);
        if (organizationId === failing.id) throw new Error("boom");
        return syncScheduleFeed(organizationId, { ...options, publicationIds: [pub] });
      };
      const organizationIds = [failing.id, noCalendar.id, ids.org];
      const first = await syncScheduleFeedForAll({ today: "2027-03-01", organizationIds, sync });
      expect(first).toMatchObject({ organizations: 2, failed: 1, created: 2 });
      expect(seen.sort()).toEqual([failing.id, ids.org].sort());
      expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).toEqual(["2027-03-02", "2027-03-09"]);
      expect(await syncScheduleFeedForAll({ today: "2027-03-01", organizationIds, sync })).toMatchObject({ created: 0, moved: 0, removed: 0 });
    } finally {
      await db.organization.deleteMany({ where: { id: { in: [failing.id, noCalendar.id] } } });
      await db.plan.deleteMany({ where: { id: bare.id } });
    }
  });

  it("the usual writer becomes the registry guru (no copied name); registry merges and code renames are not a person's edit", async () => {
    const db = rawPrisma();
    ids.publisher = (await db.ispyPublisher.create({ data: { name: `Feed house ${suffix}`, linkedOrganizationId: ids.org } })).id;
    ids.guru = (await db.ispyGuru.create({ data: { name: `Gina ${suffix}`, publisherId: ids.publisher } })).id;
    ids.keeper = (await db.ispyGuru.create({ data: { name: `Gina Keeper ${suffix}`, publisherId: ids.publisher } })).id;
    const editor = (await tenantDb(ids.org).pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brand, name: `Gina ${suffix}`, slug: `gina-${suffix}`, ispyGuruId: ids.guru } })).id;
    const pub = await newPub("GU", "Guru Letter", { scheduleWriterId: editor });
    await setSchedule(pub, TUE);
    await run(pub, "2027-03-01");
    const [item] = await linkedOf(pub);
    const row = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: item!.id }, select: { guruId: true, writer: true } });
    expect(row).toEqual({ guruId: ids.guru, writer: null });

    // The registry folds the guru into another: the items follow, and stay the schedule's.
    await platformTx((tx) => mergeGuruInto(tx, ids.guru, ids.keeper));
    const merged = await tenantDb(ids.org).calendarIssue.findMany({ where: { schedulePublicationId: pub, deletedAt: null }, select: { guruId: true, scheduleTouchedAt: true } });
    expect(merged.map((i) => i.guruId)).toEqual([ids.keeper, ids.keeper]);
    expect(merged.every((i) => i.scheduleTouchedAt === null)).toBe(true);

    // A system rename of the pub code repoints the items without marking them touched.
    const code = `GU${S}`;
    await platformTx(async (tx) => {
      await tx.calendarPublication.update({ where: { id: pub }, data: { code: `GN${S}` } });
      await repointPubCode(tx, ids.brand, code, `GN${S}`);
    });
    const renamed = await tenantDb(ids.org).calendarIssue.findMany({ where: { schedulePublicationId: pub, deletedAt: null }, select: { publicationCode: true, scheduleTouchedAt: true } });
    expect(renamed).toEqual([
      { publicationCode: `GN${S}`, scheduleTouchedAt: null },
      { publicationCode: `GN${S}`, scheduleTouchedAt: null },
    ]);
    expect(await run(pub, "2027-03-01")).toMatchObject({ created: 0, moved: 0, removed: 0, updated: 0, unlinked: 0 });
  });

  it("a person editing an item while the feed moves it wins: the edit is kept and the slot gets a new item", async () => {
    const pub = await newPub("CC", "Concurrent Weekly");
    await setSchedule(pub, TUE);
    await run(pub, "2027-03-01");
    const [first] = await linkedOf(pub);
    await setSchedule(pub, { ...TUE, days: [4] });

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let edited!: () => void;
    const editDone = new Promise<void>((r) => (edited = r));
    // The person's save holds the row (not committed yet) while the feed tries to move it.
    const person = withOrgContext(rawPrisma(), ids.org, async (tx) => {
      await tx.calendarIssue.updateMany({ where: { id: first!.id }, data: { title: "Person's title", updatedById: ids.user } });
      edited();
      await gate;
    }, { timeout: 20_000 });
    await editDone;
    const feed = run(pub, "2027-03-01");
    await new Promise((r) => setTimeout(r, 400));
    release();
    await person;
    expect(await feed).toMatchObject({ moved: 1, created: 1 });

    const kept = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: first!.id }, select: { title: true, mailDate: true, scheduleTouchedAt: true, deletedAt: true } });
    expect(kept).toMatchObject({ title: "Person's title", deletedAt: null });
    expect(day(kept!.mailDate)).toBe("2027-03-02");
    expect(kept!.scheduleTouchedAt).not.toBeNull();
    const slots = (await linkedOf(pub)).filter((i) => !i.scheduleTouchedAt).map((i) => day(i.scheduleDate));
    expect(slots).toEqual(["2027-03-04", "2027-03-11"]);
  });

  it("Planner skip removes the untouched item for good; undo brings the slot's item back", async () => {
    const pub = await newPub("SK", "Skip Weekly");
    await setSchedule(pub, TUE);
    await syncScheduleFeed(ids.org, { publicationIds: [pub], actorId: ids.user });
    const [first] = await linkedOf(pub);
    const date = day(first!.scheduleDate)!;
    await addScheduleSkip(scope(), pub, "issue", date, "Holiday");
    // The feed's own removals are hard deletes (they never were a person's): not in the Trash.
    expect(await rawPrisma().calendarIssue.findUnique({ where: { id: first!.id }, select: { id: true } })).toBeNull();
    const skip = await tenantDb(ids.org).editorialScheduleSkip.findFirst({ where: { calendarPublicationId: pub, skipDate: new Date(`${date}T00:00:00Z`) }, select: { id: true, reason: true } });
    expect(skip).toMatchObject({ reason: "Holiday" });
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).not.toContain(date);
    expect(await removeScheduleSkip(scope(), skip!.id)).toBe(true);
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).toContain(date);
  });

  it("removing a linked item records the person's skip; restoring it from the Trash keeps the link when the slot is free, else unlinks it", async () => {
    const pub = await newPub("RS", "Restore Weekly");
    await setSchedule(pub, TUE);
    await syncScheduleFeed(ids.org, { publicationIds: [pub], actorId: ids.user });
    const [first] = await linkedOf(pub);
    const date = day(first!.scheduleDate)!;
    const row = async () => (await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: first!.id } }))!;
    const skipOf = () => tenantDb(ids.org).editorialScheduleSkip.findFirst({ where: { calendarPublicationId: pub, skipDate: new Date(`${date}T00:00:00Z`) }, select: { id: true, createdById: true } });

    await deleteIssueRecord(scope(), await row());
    expect(await skipOf()).toMatchObject({ createdById: ids.user });
    expect((await linkedOf(pub)).map((i) => day(i.scheduleDate))).not.toContain(date);

    // Slot free: it comes back linked, and the skip its removal made is gone.
    expect(await restoreFromTrash(ids.org, ids.brand, "issue", first!.id, ids.user)).toEqual({ events: [], issues: [first!.id] });
    expect(await row()).toMatchObject({ deletedAt: null, schedulePublicationId: pub });
    expect(await skipOf()).toBeNull();

    // Removed again, the skip undone: the schedule fills the slot with a new item, so the restored one comes back unlinked.
    await deleteIssueRecord(scope(), await row());
    await removeScheduleSkip(scope(), (await skipOf())!.id);
    const filler = (await linkedOf(pub)).find((i) => day(i.scheduleDate) === date);
    expect(filler).toBeDefined();
    expect(await restoreFromTrash(ids.org, ids.brand, "issue", first!.id, ids.user)).toEqual({ events: [], issues: [first!.id] });
    expect(await row()).toMatchObject({ deletedAt: null, schedulePublicationId: null, scheduleDate: null });
    expect((await linkedOf(pub)).find((i) => day(i.scheduleDate) === date)?.id).toBe(filler!.id);
  });

  it("a person moving a linked item to another date takes it off its slot, and the slot is filled again", async () => {
    const pub = await newPub("MV", "Moved Weekly");
    await setSchedule(pub, TUE);
    await run(pub, "2027-03-01");
    const [first, second] = await linkedOf(pub);
    // Moved onto the next slot's date: two items would share 03-09 while 03-02 stays empty.
    await tenantDb(ids.org).calendarIssue.updateMany({ where: { id: first!.id }, data: { mailDate: new Date("2027-03-09T00:00:00Z"), updatedById: ids.user } });
    expect(await run(pub, "2027-03-01")).toMatchObject({ unlinked: 1, moved: 1 });
    const movedRow = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: first!.id }, select: { mailDate: true, schedulePublicationId: true, offScheduleAt: true } });
    expect(day(movedRow!.mailDate)).toBe("2027-03-09");
    expect(movedRow!.schedulePublicationId).toBeNull();
    expect(movedRow!.offScheduleAt).not.toBeNull();
    // The one item left on the schedule fills 03-02; 03-09 has the person's item only.
    expect((await linkedOf(pub)).map((i) => [i.id, day(i.scheduleDate), day(i.mailDate)])).toEqual([[second!.id, "2027-03-02", "2027-03-02"]]);
  });

  it("an item with send stats is never moved or deleted by the feed", async () => {
    const pub = await newPub("ST", "Stats Weekly");
    await setSchedule(pub, TUE);
    await run(pub, "2027-03-01");
    const [first] = await linkedOf(pub);
    await tenantDb(ids.org).calendarSendStat.create({ data: { organizationId: ids.org, issueId: first!.id, delivered: 1000 } });
    await setSchedule(pub, { ...TUE, days: [4] });
    expect(await run(pub, "2027-03-01")).toMatchObject({ unlinked: 1 });
    const kept = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: first!.id }, select: { mailDate: true, deletedAt: true, schedulePublicationId: true } });
    expect(kept).toMatchObject({ deletedAt: null, schedulePublicationId: null });
    expect(day(kept!.mailDate)).toBe("2027-03-02");
    expect(await tenantDb(ids.org).calendarSendStat.count({ where: { issueId: first!.id } })).toBe(1);
    await setSchedule(pub, NONE);
    await run(pub, "2027-03-01");
    expect(await tenantDb(ids.org).calendarIssue.count({ where: { id: first!.id, deletedAt: null } })).toBe(1);
  });

  it("a person's content restriction change freezes a linked item; moving restrictions between brands does not", async () => {
    const pub = await newPub("RX", "Restricted Weekly");
    await setSchedule(pub, TUE);
    await run(pub, "2027-03-01");
    const [first] = await linkedOf(pub);
    const t = tenantDb(ids.org);
    const pro = (await t.calendarContentRestriction.create({ data: { organizationId: ids.org, brandId: ids.brand, name: `Pro ${suffix}` }, select: { id: true } })).id;
    const touched = async () => (await t.calendarIssue.findFirst({ where: { id: first!.id }, select: { scheduleTouchedAt: true } }))!.scheduleTouchedAt;

    // A system move (brand fold / record move) repoints the links: not a person's change.
    await platformTx((tx) => tx.calendarIssueRestriction.create({ data: { organizationId: ids.org, issueId: first!.id, restrictionId: pro } }));
    const other = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: "Feed other", slug: `sf2-${suffix}`, niche: "finance" } });
    await platformTx((tx) => repointIssueRestrictions(tx, [first!.id], other.id));
    expect(await touched()).toBeNull();

    // A person clears the restrictions (issue save, quick add and agent tools all write through this).
    await withOrgContext(rawPrisma(), ids.org, (tx) => writeIssueRestrictions(tx, ids.org, first!.id, []));
    expect(await touched()).not.toBeNull();
    await setSchedule(pub, { ...TUE, days: [4] });
    await run(pub, "2027-03-01");
    const row = await t.calendarIssue.findFirst({ where: { id: first!.id }, select: { mailDate: true, deletedAt: true } });
    expect(row!.deletedAt).toBeNull();
    expect(day(row!.mailDate)).toBe("2027-03-02");
  });
});
