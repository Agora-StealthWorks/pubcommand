import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { guruChoices, resolveGuruChoice, shortListNames, type CalendarRegistry } from "./registry-links-core";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

describe("calendar registry pickers: list names and guru choices (pure)", () => {
  it("drops the publication's name or code in front of a list's name, but never to nothing or to a repeat", () => {
    const lists = [
      { id: "a", name: "McCall Innovation Report Editorial" },
      { id: "b", name: "XAI - Dedicated" },
      { id: "c", name: "XAIR Promo" },
      { id: "d", name: "McCall Innovation Report" },
    ];
    expect(Object.fromEntries(shortListNames(lists, { name: "McCall Innovation Report", code: "XAI" }))).toEqual({
      a: "Editorial",
      b: "Dedicated",
      c: "XAIR Promo",
      d: "McCall Innovation Report",
    });
    // Two lists that would both become "Editorial" keep their whole names.
    const twins = shortListNames(
      [
        { id: "x", name: "XAI Editorial" },
        { id: "y", name: "XAI: Editorial" },
      ],
      { name: "Innovation", code: "XAI" },
    );
    expect([...twins.values()].sort()).toEqual(["XAI Editorial", "XAI: Editorial"]);
  });

  it("labels gurus once for the shared picker, telling same-name gurus apart, and resolves a label or id", () => {
    const registry: CalendarRegistry = {
      publications: [{ id: "p1", name: "Penny Report", code: "PR", setupRecordId: null }],
      gurus: [
        { id: "g1", name: "Sam Lee", aliases: [], publicationIds: ["p1"] },
        { id: "g2", name: "Sam Lee", aliases: [], publicationIds: [] },
        { id: "g3", name: "Ann", aliases: [], publicationIds: [] },
      ],
      lists: [],
    };
    expect(guruChoices(registry).map((c) => c.label)).toEqual(["Sam Lee (Penny Report)", "Sam Lee", "Ann"]);
    expect(resolveGuruChoice(registry, "sam lee (penny report)")).toBe("g1");
    expect(resolveGuruChoice(registry, "g3")).toBe("g3");
    expect(resolveGuruChoice(registry, "Nobody")).toBeNull();
  });
});

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

describe("calendar registry links: review fixes (database)", async () => {
  const { createEventRecord, updateEventRecord, createIssueRecord, updateIssueRecord } = await import("./records");
  const { eventGuruIds } = await import("./registry-links");
  const { needsLinking, needsLinkingCount, keepAsTyped, ignoreUnknownCode, linkIssuePublication } = await import("./needs-linking");
  const { clearIssueListsNotOfTheirPublication } = await import("./issue-lists");
  const { bulkRemove, undoBulkRemove } = await import("../publications/bulk");
  const { clearRegistryCache } = await import("../promo-model/registry-links");

  const sfx = randomBytes(4).toString("hex");
  const S = sfx.toUpperCase();
  const ids: Record<string, string> = {};
  const scope = () => ({ organizationId: ids.org!, brandId: ids.brand!, actorId: ids.user! });
  const form = (values: Record<string, string | string[]>) => {
    const f = new FormData();
    for (const [key, value] of Object.entries(values)) for (const v of Array.isArray(value) ? value : [value]) f.append(key, v);
    return f;
  };
  const must = <T,>(row: T | null): T => {
    if (!row) throw new Error("row not found");
    return row;
  };
  const issue = async (id: string) => must(await tenantDb(ids.org!).calendarIssue.findFirst({ where: { id } }));
  const event = async (id: string) => must(await tenantDb(ids.org!).calendarEvent.findFirst({ where: { id } }));

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    ids.plan = (await db.plan.create({ data: { key: `crr-${sfx}`, name: "Calendar review test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `Cal Review ${S}`, slug: `crr-${sfx}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.user = (await db.user.create({ data: { email: `crr-${sfx}@example.com`, name: "Calendar review staff" } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: `Review ${S}`, slug: `crr-${sfx}`, niche: "finance" } })).id;
    const db2 = tenantDb(ids.org);
    ids.setupX = (await db2.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: "RX", name: `Review X ${S}` } })).id;
    ids.setupY = (await db2.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: "RY", name: `Review Y ${S}` } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Review House ${S}`, type: "INTERNAL", linkedOrganizationId: ids.org } })).id;
      ids.pubX = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Review X ${S}`, code: `RX${S}`, linkedCalendarPublicationId: ids.setupX, linkedBrandId: ids.brand } })).id;
      ids.pubY = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Review Y ${S}`, code: `RY${S}`, linkedCalendarPublicationId: ids.setupY, linkedBrandId: ids.brand } })).id;
      ids.listX = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.pubX, name: `Review X Editorial ${S}` } })).id;
      ids.listX2 = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.pubX, name: `Review X Promo ${S}` } })).id;
      ids.listY = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.pubY, name: `Review Y Editorial ${S}` } })).id;
      ids.guru1 = (await tx.ispyGuru.create({ data: { name: `Review Guru One ${S}`, publisherId: ids.publisher } })).id;
      ids.guru2 = (await tx.ispyGuru.create({ data: { name: `Review Guru Two ${S}`, publisherId: ids.publisher } })).id;
      ids.guru3 = (await tx.ispyGuru.create({ data: { name: `Review Guru Three ${S}`, publisherId: ids.publisher } })).id;
    });
    clearRegistryCache();
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru1!, ids.guru2!, ids.guru3!] } } });
      await tx.ispyList.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublication.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
    clearRegistryCache();
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("sets host gurus on this and the following occurrences of a series, and leaves earlier ones alone", async () => {
    const made = await createEventRecord(scope(), form({ name: "Weekly live", eventDate: "2027-01-04", repeat: "weekly", repeatUntil: "2027-01-25", guruIds: [ids.guru1!] }));
    if (!made.ok) throw new Error(made.error);
    const occurrences = await tenantDb(ids.org!).calendarEvent.findMany({ where: { seriesId: (await event(made.id)).seriesId! }, select: { id: true, eventDate: true } });
    const ordered = occurrences.sort((a, b) => a.eventDate!.getTime() - b.eventDate!.getTime()).map((o) => o.id);
    expect(ordered).toHaveLength(4);
    // Every occurrence starts with the series' host.
    const start = await eventGuruIds(ids.org!, ordered);
    expect(ordered.map((id) => start.get(id))).toEqual(ordered.map(() => [ids.guru1]));
    // "This and the following" from the second one: the first keeps its host.
    const second = await event(ordered[1]!);
    const saved = await updateEventRecord(scope(), second, form({ name: "Weekly live", eventDate: "2027-01-11", scope: "following", repeat: "weekly", repeatUntil: "2027-01-25", guruIds: [ids.guru2!, ids.guru3!] }));
    if (!saved.ok) throw new Error(saved.error);
    const after = await eventGuruIds(ids.org!, ordered);
    expect(after.get(ordered[0]!)).toEqual([ids.guru1]);
    for (const id of ordered.slice(1)) expect(after.get(id)).toEqual([ids.guru2, ids.guru3]);
  });

  it("clears an issue's list when its publication changes, and refuses a list picked from another publication", async () => {
    const made = await createIssueRecord(scope(), form({ title: "Moving issue", publicationCode: "RX", listId: ids.listX! }));
    if (!made.ok) throw new Error(made.error);
    expect((await issue(made.id)).listId).toBe(ids.listX);
    // The form still sends the old list (no script ran): it is cleared, not refused and not kept.
    const moved = await updateIssueRecord(scope(), await issue(made.id), form({ title: "Moving issue", publicationCode: "RY", listId: ids.listX! }));
    expect(moved).toEqual({ ok: true, id: made.id });
    expect((await issue(made.id)).listId).toBeNull();
    // A list of the old publication picked on purpose is refused.
    const wrong = await updateIssueRecord(scope(), await issue(made.id), form({ title: "Moving issue", publicationCode: "RY", listId: ids.listX2! }));
    expect(wrong).toMatchObject({ ok: false });
    await updateIssueRecord(scope(), await issue(made.id), form({ title: "Moving issue", publicationCode: "RY", listId: ids.listY! }));
    expect((await issue(made.id)).listId).toBe(ids.listY);
    // Linking an unknown code on Needs linking clears the list too.
    await tenantDb(ids.org!).calendarIssue.updateMany({ where: { id: made.id }, data: { publicationCode: "GONE" } });
    expect(await linkIssuePublication(scope(), made.id, `RX · Review X ${S}`)).toEqual({ ok: true });
    expect(await issue(made.id)).toMatchObject({ publicationCode: "RX", listId: null });
  });

  it("clears issues' lists that moved to another publication or were retired", async () => {
    const made = await createIssueRecord(scope(), form({ title: "Listed issue", publicationCode: "RY", listId: ids.listY! }));
    if (!made.ok) throw new Error(made.error);
    const keep = await createIssueRecord(scope(), form({ title: "Kept issue", publicationCode: "RX", listId: ids.listX! }));
    if (!keep.ok) throw new Error(keep.error);
    await platformTx(async (tx) => {
      await tx.ispyList.update({ where: { id: ids.listY }, data: { publicationId: ids.pubX } });
      expect(await clearIssueListsNotOfTheirPublication(tx, [ids.listY!, ids.listX!])).toBe(1);
      await tx.ispyList.update({ where: { id: ids.listY }, data: { publicationId: ids.pubY } });
    });
    expect((await issue(made.id)).listId).toBeNull();
    expect((await issue(keep.id)).listId).toBe(ids.listX);
  });

  it("keeps an unknown publication code on the list after Keep as typed; Ignore hides only that row, audited", async () => {
    const lost = await tenantDb(ids.org!).calendarIssue.create({ data: { organizationId: ids.org!, brandId: ids.brand!, title: "Lost issue", publicationCode: "ZZ", writer: "Some Freelancer" }, select: { id: true } });
    const row = async () => (await needsLinking(ids.org!, ids.brand!)).find((i) => i.id === lost.id);
    expect(await row()).toMatchObject({ writer: { name: "Some Freelancer" }, unknownCode: "ZZ" });
    const before = await needsLinkingCount(ids.org!, ids.brand!);
    expect(await keepAsTyped(scope(), "issue", lost.id)).toEqual({ ok: true });
    expect(await row()).toMatchObject({ writer: null, unknownCode: "ZZ" });
    expect(await ignoreUnknownCode(scope(), lost.id)).toEqual({ ok: true });
    expect(await row()).toBeUndefined();
    expect(await needsLinkingCount(ids.org!, ids.brand!)).toBe(before - 1);
    const audit = await rawPrisma().auditLog.findFirst({ where: { organizationId: ids.org, targetId: lost.id, action: "calendar.issue.code_ignored" }, select: { metadata: true } });
    expect(audit?.metadata).toMatchObject({ publicationCode: "ZZ" });
    // Another unknown code comes back.
    await tenantDb(ids.org!).calendarIssue.updateMany({ where: { id: lost.id }, data: { publicationCode: "QQ" } });
    expect(await row()).toMatchObject({ unknownCode: "QQ" });
  });

  it("shows linked gurus' names in Calendar sync (hosts, writer), read from the registry", async () => {
    const { loadSyncEntries } = await import("./sync/entries");
    const made = await createEventRecord(scope(), form({ name: "Synced live", eventDate: "2027-02-01", guruIds: [ids.guru1!], hosts: "Guest Speaker" }));
    const iss = await createIssueRecord(scope(), form({ title: "Synced issue", publicationCode: "RX", mailDate: "2027-02-01", guruId: ids.guru2! }));
    if (!made.ok || !iss.ok) throw new Error("not saved");
    const entries = await loadSyncEntries(ids.org!, `crr-${sfx}`, [{ id: ids.brand!, name: "Review" }], "2027-01-31", "2027-02-02");
    const ev = entries.find((e) => e.key === `event:${made.id}`);
    expect(ev?.description).toContain(`Review Guru One ${S}, Guest Speaker`);
    expect(entries.find((e) => e.key === `issue:${iss.id}`)?.description).toContain(`Review Guru Two ${S}`);
  });

  it("Undo of a guru removal never overwrites a writer typed after the removal", async () => {
    const untouched = await createIssueRecord(scope(), form({ title: "Untouched", publicationCode: "RX", guruId: ids.guru3! }));
    const retyped = await createIssueRecord(scope(), form({ title: "Retyped", publicationCode: "RX", guruId: ids.guru3! }));
    if (!untouched.ok || !retyped.ok) throw new Error("issue not saved");
    const removed = await bulkRemove("guru", [ids.guru3!], ids.user!);
    expect(removed.removed.map((r) => r.id)).toEqual([ids.guru3]);
    expect((await issue(retyped.id)).guruId).toBeNull();
    // Someone types a writer in the meantime.
    await tenantDb(ids.org!).calendarIssue.updateMany({ where: { id: retyped.id }, data: { writer: "Pat Freelancer" } });
    await undoBulkRemove(removed.batch, ids.user!);
    expect(await issue(untouched.id)).toMatchObject({ guruId: ids.guru3, writer: null });
    expect(await issue(retyped.id)).toMatchObject({ guruId: null, writer: "Pat Freelancer" });
  });
});
