import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { matchGuru, pickEventLinks, pickIssueLinks, resolveNames, reviewedAfterSave, type CalendarRegistry } from "./registry-links-core";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const guru = (id: string, name: string, aliases: string[] = []) => ({ id, name, aliases, publicationIds: [] });
const registry: CalendarRegistry = {
  publications: [{ id: "p1", name: "Penny Stock Update", code: "PSU", setupRecordId: "s1" }],
  gurus: [guru("g1", "Nate Bear", ["Nathan Bear"]), guru("g2", "Ann Editor"), guru("g3", "Sam Lee", ["S. Lee"]), guru("g4", "Samuel Lee", ["S Lee"])],
  lists: [
    { id: "l1", name: "PSU Editorial", publicationId: "p1" },
    { id: "l2", name: "Other Editorial", publicationId: "p2" },
  ],
};

describe("calendar registry pickers (pure)", () => {
  it("matches a typed name to one guru by name or alias, and reports several", () => {
    expect(matchGuru(registry.gurus, "  nathan BEAR ")).toMatchObject({ kind: "linked", guru: { id: "g1" } });
    expect(matchGuru(registry.gurus, "s lee").kind).toBe("ambiguous");
    expect(matchGuru(registry.gurus, "Someone Else").kind).toBe("none");
    expect(resolveNames(registry.gurus, ["Ann Editor", "Guest", "nate bear", "Nathan Bear", "S Lee", "Guest"])).toEqual({ guruIds: ["g2", "g1"], leftover: ["Guest", "S Lee"] });
  });

  it("accepts only the organization's records (or the event's own), and links typed hosts that name a guru", () => {
    const out = pickEventLinks({ publicationId: "p1", guruIds: ["g2", "not-ours", "g2"], guestHosts: ["Nate Bear", "Guest Speaker"] }, registry, null);
    expect(out).toEqual({ publicationId: "p1", guruIds: ["g2", "g1"], hosts: ["Guest Speaker"] });
    expect(pickEventLinks({ publicationId: "someone-elses", guruIds: [], guestHosts: [] }, registry, null).publicationId).toBeNull();
    // A link the event already has stays selectable even when the picker no longer offers it.
    expect(pickEventLinks({ publicationId: "old-pub", guruIds: ["old-guru"], guestHosts: [] }, registry, { publicationId: "old-pub", guruIds: ["old-guru"] })).toEqual({ publicationId: "old-pub", guruIds: ["old-guru"], hosts: [] });
  });

  it("links an issue's guru, turns a typed guru name into the link, and keeps lists to the issue's publication", () => {
    expect(pickIssueLinks({ guruId: "", listId: "l1", writer: "Ann Editor" }, registry, "p1", null)).toEqual({ guruId: "g2", listId: "l1", writer: null });
    // A staff writer stays as text next to the picked guru; a list of another publication is refused.
    expect(pickIssueLinks({ guruId: "g1", listId: "l2", writer: "Pat Copywriter" }, registry, "p1", null)).toEqual({ guruId: "g1", listId: null, writer: "Pat Copywriter" });
    // A typed name of another guru never replaces the picked one.
    expect(pickIssueLinks({ guruId: "g1", listId: "", writer: "Ann Editor" }, registry, "p1", null)).toEqual({ guruId: "g1", listId: null, writer: "Ann Editor" });
    expect(pickIssueLinks({ guruId: "not-ours", listId: "", writer: null }, registry, "p1", null).guruId).toBeNull();
    // Its own list is kept while the publication is unchanged, dropped when the publication changes.
    const current = { guruId: "old-guru", listId: "old-list", registryPublicationId: "p1" };
    expect(pickIssueLinks({ guruId: "old-guru", listId: "old-list", writer: null }, registry, "p1", current)).toEqual({ guruId: "old-guru", listId: "old-list", writer: null });
    expect(pickIssueLinks({ guruId: "", listId: "old-list", writer: null }, registry, "p2", current).listId).toBeNull();
  });

  it("keeps the review mark only while the leftover text is what was reviewed", () => {
    const at = new Date("2026-12-01T00:00:00Z");
    expect(reviewedAfterSave(["Guest", "Pat"], ["pat", "guest"], at)).toBe(at);
    expect(reviewedAfterSave(["Guest"], ["Guest", "New Person"], at)).toBeNull();
    expect(reviewedAfterSave(["Guest"], [], at)).toBeNull();
    expect(reviewedAfterSave([null], ["Pat"], null)).toBeNull();
  });
});

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

describe("calendar registry links (database)", async () => {
  const { loadCalendarRegistry, eventGuruIds, setEventGurus } = await import("./registry-links");
  const { needsLinking, linkEventHost, linkIssueWriter, keepAsTyped } = await import("./needs-linking");
  const { mergeGuruInto, mergePublicationInto, mergeListInto } = await import("../ispy/merge");
  const { bulkRemove, undoBulkRemove } = await import("../publications/bulk");
  const { clearRegistryCache } = await import("../promo-model/registry-links");

  const sfx = randomBytes(4).toString("hex");
  const S = sfx.toUpperCase();
  const ids: Record<string, string> = {};
  const scope = () => ({ organizationId: ids.org!, brandId: ids.brand!, actorId: ids.user! });
  const eventRow = (id: string) => tenantDb(ids.org!).calendarEvent.findFirst({ where: { id }, select: { publicationId: true, hosts: true, linksReviewedAt: true } });
  const issueRow = (id: string) => tenantDb(ids.org!).calendarIssue.findFirst({ where: { id }, select: { guruId: true, listId: true, writer: true } });

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    ids.plan = (await db.plan.create({ data: { key: `crl-${sfx}`, name: "Calendar links test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `Cal Links ${S}`, slug: `crlw-${sfx}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.user = (await db.user.create({ data: { email: `crlw-${sfx}@example.com`, name: "Calendar links staff" } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: `Main ${S}`, slug: `crlw-${sfx}`, niche: "finance" } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Links House ${S}`, type: "INTERNAL", linkedOrganizationId: ids.org } })).id;
      ids.foreign = (await tx.ispyPublisher.create({ data: { name: `Links Rival ${S}`, type: "COMPETITOR" } })).id;
      ids.pubA = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Links A ${S}`, code: `LA${S}` } })).id;
      ids.pubB = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Links B ${S}`, code: `LB${S}` } })).id;
      ids.rivalPub = (await tx.ispyPublication.create({ data: { publisherId: ids.foreign, name: `Rival ${S}`, code: `RV${S}` } })).id;
      ids.listA = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.pubA, name: `Links A Editorial ${S}` } })).id;
      ids.listA2 = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.pubA, name: `Links A Extra ${S}` } })).id;
      ids.guru1 = (await tx.ispyGuru.create({ data: { name: `Links Guru One ${S}`, publisherId: ids.publisher } })).id;
      ids.guru2 = (await tx.ispyGuru.create({ data: { name: `Links Guru Two ${S}`, publisherId: ids.publisher } })).id;
      ids.rival = (await tx.ispyGuru.create({ data: { name: `Links Rival Guru ${S}`, publisherId: ids.foreign } })).id;
    });
    clearRegistryCache();
    const db2 = tenantDb(ids.org);
    const ev = (name: string, data: Record<string, unknown> = {}) => db2.calendarEvent.create({ data: { organizationId: ids.org!, brandId: ids.brand!, name, ...data }, select: { id: true } });
    ids.event = (await ev("Webinar", { publicationId: ids.pubA, hosts: ["Guest Person"] })).id;
    ids.series = (await db2.calendarSeries.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Weekly", frequency: "weekly", startsOn: new Date("2026-12-01T00:00:00Z"), profile: { name: "Weekly", publicationId: ids.pubA } }, select: { id: true } })).id;
    await setEventGurus(ids.org, [ids.event], [ids.guru1, ids.guru2]);
    await db2.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: "LA", name: `Links A ${S}` } });
    ids.issue = (await db2.calendarIssue.create({ data: { organizationId: ids.org, brandId: ids.brand, title: "Issue", publicationCode: "LA", guruId: ids.guru1, listId: ids.listA2, writer: `links guru two ${S}` }, select: { id: true } })).id;
    ids.lost = (await db2.calendarIssue.create({ data: { organizationId: ids.org, brandId: ids.brand, title: "Lost issue", publicationCode: "ZZ" }, select: { id: true } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru1!, ids.guru2!, ids.rival!] } } });
      await tx.ispyList.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublication.deleteMany({ where: { publisherId: { in: [ids.publisher!, ids.foreign!] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher!, ids.foreign!] } } });
    });
    clearRegistryCache();
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("offers only the organization's own publications, gurus and lists", async () => {
    const reg = await loadCalendarRegistry(ids.org!, ids.brand!);
    expect(reg.publications.map((p) => p.id).sort()).toEqual([ids.pubA, ids.pubB].sort());
    expect(reg.gurus.map((g) => g.id).sort()).toEqual([ids.guru1, ids.guru2].sort());
    expect(reg.lists.map((l) => l.id).sort()).toEqual([ids.listA, ids.listA2].sort());
  });

  it("lists leftover text on Needs linking and links it to the picked guru (never a new record)", async () => {
    const items = await needsLinking(ids.org!, ids.brand!);
    const ev = items.find((i) => i.kind === "event" && i.id === ids.event);
    expect(ev && ev.kind === "event" ? ev.names.map((n) => n.name) : []).toEqual(["Guest Person"]);
    const iss = items.find((i) => i.kind === "issue" && i.id === ids.issue);
    expect(iss && iss.kind === "issue" ? [iss.writer?.candidates, iss.unknownCode] : []).toEqual([[ids.guru2], null]);
    // An issue whose code is none of the brand's Publication Setup publications.
    const lost = items.find((i) => i.kind === "issue" && i.id === ids.lost);
    expect(lost && lost.kind === "issue" ? [lost.writer, lost.unknownCode] : []).toEqual([null, "ZZ"]);
    // Another organization's guru is refused.
    expect(await linkEventHost(scope(), ids.event!, "Guest Person", ids.rival!)).toMatchObject({ ok: false });
    expect(await linkIssueWriter(scope(), ids.issue!, ids.guru2!)).toEqual({ ok: true });
    expect(await issueRow(ids.issue!)).toMatchObject({ guruId: ids.guru2, writer: null });
    expect(await keepAsTyped(scope(), "event", ids.event!)).toEqual({ ok: true });
    expect((await eventRow(ids.event!))?.linksReviewedAt).toBeInstanceOf(Date);
    const after = await needsLinking(ids.org!, ids.brand!);
    expect(after.some((i) => i.id === ids.event || i.id === ids.issue)).toBe(false);
  });

  it("follows registry merges: gurus, publications (series too) and lists", async () => {
    await platformTx((tx) => mergeGuruInto(tx, ids.guru1!, ids.guru2!));
    expect(await eventGuruIds(ids.org!, [ids.event!])).toEqual(new Map([[ids.event!, [ids.guru2!]]]));
    await platformTx((tx) => mergeListInto(tx, ids.listA2!, ids.listA!));
    expect((await issueRow(ids.issue!))?.listId).toBe(ids.listA);
    await platformTx((tx) => mergePublicationInto(tx, ids.pubA!, ids.pubB!));
    expect((await eventRow(ids.event!))?.publicationId).toBe(ids.pubB);
    const series = await tenantDb(ids.org!).calendarSeries.findFirst({ where: { id: ids.series }, select: { profile: true } });
    expect((series?.profile as { publicationId?: string }).publicationId).toBe(ids.pubB);
  });

  it("clears links when a registry record is removed, and Undo puts them back", async () => {
    const pub = await bulkRemove("publication", [ids.pubB!], ids.user!);
    expect(pub.removed.map((r) => r.id)).toEqual([ids.pubB]);
    expect((await eventRow(ids.event!))?.publicationId).toBeNull();
    const cleared = await tenantDb(ids.org!).calendarSeries.findFirst({ where: { id: ids.series }, select: { profile: true } });
    expect((cleared?.profile as { publicationId?: string }).publicationId).toBeUndefined();
    await undoBulkRemove(pub.batch, ids.user!);
    expect((await eventRow(ids.event!))?.publicationId).toBe(ids.pubB);
    const back = await tenantDb(ids.org!).calendarSeries.findFirst({ where: { id: ids.series }, select: { profile: true } });
    expect((back?.profile as { publicationId?: string }).publicationId).toBe(ids.pubB);

    const g = await bulkRemove("guru", [ids.guru2!], ids.user!);
    expect(g.removed.map((r) => r.id)).toEqual([ids.guru2]);
    expect((await eventGuruIds(ids.org!, [ids.event!])).get(ids.event!) ?? []).toEqual([]);
    expect((await issueRow(ids.issue!))?.guruId).toBeNull();
    await undoBulkRemove(g.batch, ids.user!);
    expect((await eventGuruIds(ids.org!, [ids.event!])).get(ids.event!)).toEqual([ids.guru2]);
    expect((await issueRow(ids.issue!))?.guruId).toBe(ids.guru2);
  });
});
