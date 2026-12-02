import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Publication Setup saves schedule follow-up work with next/server's after(): run it on demand.
const pendingAfter: (() => unknown)[] = [];
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), after: (fn: () => unknown) => void pendingAfter.push(fn) }));
import { rawPrisma, tenantDb, TenantIsolationError } from "@pubcommand/db";
import { approveCandidate, previewRuleOnRecent } from "./admin";
import { ispyDb } from "./db";
import { ingestAndProcess } from "./pipeline";
import { countFeed, feedCounts, feedFacets, getCopy, getEmail, listFeed } from "./read";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
delete process.env.ANTHROPIC_API_KEY;
for (const name of ["OPENROUTER_API_KEY", "OPENROUTER_API_BG_KEY", "OPENROUTER_API_DEV_KEY", "AI_PROVIDER"]) delete process.env[name];
delete process.env.MACHINEMAIL_API_KEY;
process.env.ISPY_INBOX_DOMAIN = "spy.test";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", mta: "", totd: "", free: "", stans: "", mb: "", mbList: "", legacy: "", seed: "", listInbox: "" };

const BODY = Array.from({ length: 50 }, (_, i) => `Line ${i}: the bull run bonanza is the setup of the quarter for options traders who want income ${suffix}`).join("\n");

function eml(input: { from: string; to: string; subject: string; body: string; id: string; date?: string; html?: string }): Uint8Array {
  const html = input.html ?? `<html><head><title>Trade of the Day</title></head><body><p>${input.body.replace(/\n/g, "<br>")}</p></body></html>`;
  return new TextEncoder().encode(
    [
      `From: Sender <${input.from}>`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      `Message-ID: <${input.id}-${suffix}@test>`,
      `Date: ${input.date ?? "Mon, 23 Nov 2026 10:00:00 +0000"}`,
      "MIME-Version: 1.0",
      'Content-Type: multipart/alternative; boundary="b"',
      "",
      "--b",
      "Content-Type: text/plain; charset=utf-8",
      "",
      input.body,
      "--b",
      "Content-Type: text/html; charset=utf-8",
      "",
      html,
      "--b--",
      "",
    ].join("\r\n"),
  );
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `ispy-${suffix}`, name: "iSpy test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `iSpy ${suffix}`, slug: `ispy-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await tenantDb(org.id).brand.create({ data: { organizationId: org.id, name: "MTA", slug: `mta-${suffix}`, niche: "finance" } });
  await ispyDb(async (tx) => {
    const mta = await tx.ispyPublisher.create({ data: { name: `MTA ${suffix}`, type: "INTERNAL", domains: [`tradeoftheday-${suffix}.com`], linkedOrganizationId: org.id, linkedBrandId: brand.id } });
    const totd = await tx.ispyPublication.create({ data: { publisherId: mta.id, name: `Trade of the Day ${suffix}`, linkedBrandId: brand.id, linkedOrganizationId: org.id } });
    const free = await tx.ispyList.create({ data: { publisherId: mta.id, publicationId: totd.id, name: `TOTD Free ${suffix}` } });
    const stans = await tx.ispyPublisher.create({ data: { name: `Stansberry ${suffix}`, type: "COMPETITOR", domains: [`stansberry-${suffix}.com`] } });
    const mb = await tx.ispyPublisher.create({ data: { name: `MarketBeat ${suffix}`, type: "AFFILIATE", excludeBrands: ["marketbeat"] } });
    const mbList = await tx.ispyList.create({ data: { publisherId: mb.id, name: `MarketBeat ${suffix}`, category: "MARKETING_FILE" } });
    const legacy = await tx.ispyInbox.create({ data: { provider: "GMAIL_LEGACY", level: "LEGACY", address: `legacy-${suffix}@gmail.com` } });
    const seed = await tx.ispyInbox.create({ data: { provider: "GMAIL_LEGACY", level: "LEGACY", address: `seed-${suffix}@gmail.com`, affiliateSeed: true, publisherId: mb.id, listId: mbList.id } });
    const listInbox = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", address: `totd-free-${suffix}@spy.test`, listId: free.id, publisherId: mta.id, publicationId: totd.id } });
    await tx.ispyRoutingRule.create({ data: { publisherId: mta.id, priority: 10, conditions: [{ field: "fromAddress", op: "equals", value: `editor@tradeoftheday-${suffix}.com` }], listId: free.id } });
    Object.assign(ids, { mta: mta.id, totd: totd.id, free: free.id, stans: stans.id, mb: mb.id, mbList: mbList.id, legacy: legacy.id, seed: seed.id, listInbox: listInbox.id });
  });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
});

afterAll(async () => {
  await ispyDb(async (tx) => {
    const emailIds = (await tx.ispyEmail.findMany({ where: { receivedInboxId: { in: [ids.legacy, ids.seed, ids.listInbox] } }, select: { id: true, copyId: true } }));
    await tx.ispyEmail.deleteMany({ where: { id: { in: emailIds.map((e) => e.id) } } });
    await tx.ispyCopy.deleteMany({ where: { id: { in: emailIds.map((e) => e.copyId).filter((x): x is string => !!x) } } });
    await tx.ispyListCandidate.deleteMany({ where: { publisherId: { in: [ids.mta, ids.stans, ids.mb] } } });
    await tx.ispyInbox.deleteMany({ where: { OR: [{ id: { in: [ids.legacy, ids.seed, ids.listInbox] } }, { publisherId: { in: [ids.mta, ids.mb] } }] } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.mta, ids.stans, ids.mb] } } });
  });
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("iSpy shared data", () => {
  it("tenant clients cannot reach iSpy tables", async () => {
    await expect((tenantDb(ids.org) as unknown as { ispyEmail: { findMany: () => Promise<unknown> } }).ispyEmail.findMany()).rejects.toThrow(TenantIsolationError);
  });

  it("routes by rule, moves mail to the list inbox, and recognises the same copy on an affiliate", async () => {
    const first = await ingestAndProcess([{ raw: eml({ from: `editor@tradeoftheday-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Last chance: Bull Run Bonanza", body: BODY, id: "a" }), inboxId: ids.legacy }]);
    expect(first.added).toBe(1);
    const second = await ingestAndProcess([{ raw: eml({ from: `offers@marketbeat-${suffix}.com`, to: `seed-${suffix}@gmail.com`, subject: "Did you see this?", body: `Hi Jane,\n${BODY}`, id: "b", date: "Fri, 27 Nov 2026 10:00:00 +0000" }), inboxId: ids.seed }]);
    expect(second.added).toBe(1);
    const dup = await ingestAndProcess([{ raw: eml({ from: `editor@tradeoftheday-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Last chance: Bull Run Bonanza", body: BODY, id: "a" }), inboxId: ids.legacy }]);
    expect(dup.duplicates).toBe(1);

    const emails = await ispyDb((tx) => tx.ispyEmail.findMany({ where: { receivedInboxId: { in: [ids.legacy, ids.seed] } }, orderBy: { receivedAt: "asc" } }));
    expect(emails).toHaveLength(2);
    expect(emails[0]!.listId).toBe(ids.free);
    expect(emails[0]!.inboxId).toBe(ids.listInbox);
    expect(emails[0]!.sendKind).toBe("INTERNAL");
    expect(emails[1]!.sendKind).toBe("AFFILIATE");
    expect(emails[1]!.listId).toBeNull();
    expect(emails[1]!.publisherId).toBe(ids.mb);
    expect(emails[0]!.copyId).toBe(emails[1]!.copyId);
    const copy = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: emails[0]!.copyId! } }));
    expect(copy).toMatchObject({ sendCount: 2, subjectCount: 2, firstSeenKind: "INTERNAL", affiliateCount: 1 });
  });

  it("the same send reaching a second inbox (old Gmail seed + new list inbox) is stored once", async () => {
    const before = await ispyDb((tx) => tx.ispyEmail.count({ where: { listId: ids.free } }));
    const twin = await ingestAndProcess([{ raw: eml({ from: `editor@tradeoftheday-${suffix}.com`, to: `totd-free-${suffix}@spy.test`, subject: "Last chance: Bull Run Bonanza", body: `Dear Ann,\n${BODY}`, id: "a-twin", date: "Mon, 23 Nov 2026 10:03:00 +0000" }), inboxId: ids.listInbox }]);
    expect(twin.added).toBe(0);
    expect(twin.duplicates).toBe(1);
    expect(await ispyDb((tx) => tx.ispyEmail.count({ where: { listId: ids.free } }))).toBe(before);
  });

  it("an internal copy teaches the linked brand's Brain", async () => {
    const email = await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { receivedInboxId: ids.legacy } }));
    const note = await tenantDb(ids.org).knowledgePage.findFirst({ where: { sourceRef: `ispy-copy:${email!.copyId}` } });
    expect(note?.body).toContain("## Sends");
    expect(note?.body).toContain("affiliate");
  });

  it("the feed is relative to the viewer, sortable and filterable by linked dropdowns", async () => {
    const viewer = { orgId: ids.org, feeds: ["FINPUB" as const] };
    const counts = await feedCounts(viewer, { publisherId: undefined });
    expect(counts.INTERNAL).toBeGreaterThanOrEqual(1);
    const internal = await listFeed(viewer, { kind: "INTERNAL", publisherId: ids.mta });
    expect(internal.rows.map((r) => r.subject)).toEqual(["Last chance: Bull Run Bonanza"]);
    expect(internal.rows[0]!.seen).toBe(2);
    const affiliate = await listFeed(viewer, { kind: "AFFILIATE", publisherId: ids.mb, sort: "seen" });
    expect(affiliate.rows[0]!.reuse).toContain("first sent internal");
    const other = await listFeed({ orgId: null, feeds: ["FINPUB"] }, { kind: "INTERNAL", publisherId: ids.mta });
    expect(other.total).toBe(1);
    // The console Inbox: "From pubs" is every non-affiliate send; affiliate sends stay on their own tab.
    const staff = { orgId: null, feeds: ["FINPUB" as const] };
    const pubs = await listFeed(staff, { kind: "PUBS", publisherId: ids.mta });
    expect(pubs.rows.length).toBeGreaterThanOrEqual(1);
    expect(pubs.rows.every((r) => r.kind !== "AFFILIATE")).toBe(true);
    expect(await countFeed(staff, { kind: "PUBS", publisherId: ids.mb })).toBe(0);
    expect(await countFeed(staff, { kind: "AFFILIATE", publisherId: ids.mb })).toBeGreaterThanOrEqual(1);
    const facets = await feedFacets(viewer, { publicationId: ids.totd });
    expect(facets.lists.map((l) => l.id)).toEqual([ids.free]);
    // Organizations never see where mail comes from; staff (platform view) do.
    const asOrg = await getEmail(viewer, internal.rows[0]!.id);
    expect(asOrg).toMatchObject({ receivedInbox: null, inbox: null, providerMeta: null, routeReason: null, rule: null });
    const asStaff = await getEmail({ orgId: null, feeds: ["FINPUB"] }, internal.rows[0]!.id);
    expect(asStaff?.receivedInbox?.address).toBe(`legacy-${suffix}@gmail.com`);
    const copy = await getCopy(viewer, internal.rows[0]!.copyId!);
    expect(copy?.sends.map((s) => s.newSubject)).toEqual([false, true]);
  });

  it("once a list's own inbox is live, the Gmail seed's copies of that list are not stored", async () => {
    await ispyDb((tx) => tx.ispyInbox.update({ where: { id: ids.listInbox }, data: { status: "ACTIVE", lastMessageAt: new Date() } }));
    const fromGmail = await ingestAndProcess([{ raw: eml({ from: `editor@tradeoftheday-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Fresh: a brand new editorial", body: `${BODY} fresh ${suffix}`, id: "gmail-after" }), inboxId: ids.legacy }]);
    expect(fromGmail.added).toBe(0);
    const fromOwn = await ingestAndProcess([{ raw: eml({ from: `editor@tradeoftheday-${suffix}.com`, to: `totd-free-${suffix}@spy.test`, subject: "Fresh: a brand new editorial", body: `${BODY} fresh ${suffix}`, id: "own-after" }), inboxId: ids.listInbox }]);
    expect(fromOwn.added).toBe(1);
    await ispyDb((tx) => tx.ispyInbox.update({ where: { id: ids.listInbox }, data: { lastMessageAt: null } }));
  });

  it("retires lists created under an affiliate and keeps their mail on the affiliate", async () => {
    const { detachAffiliateLists } = await import("./pipeline");
    const legacyList = await ispyDb((tx) => tx.ispyList.create({ data: { publisherId: ids.mb, name: `Old MB list ${suffix}`, category: "MARKETING_FILE" } }));
    const email = await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { receivedInboxId: ids.seed } }));
    await ispyDb((tx) => tx.ispyEmail.update({ where: { id: email!.id }, data: { listId: legacyList.id } }));
    const done = await detachAffiliateLists();
    expect(done.lists).toBeGreaterThanOrEqual(1);
    const after = await ispyDb((tx) => tx.ispyEmail.findUnique({ where: { id: email!.id } }));
    expect(after).toMatchObject({ listId: null, publisherId: ids.mb, sendKind: "AFFILIATE" });
    expect((await detachAffiliateLists()).lists).toBe(0);
  });

  it("an unknown list waits for approval; approving creates the list, its rule and inbox, and moves the mail", async () => {
    const html = `<html><head><title>Inner Circle Alerts</title></head><body><p>${BODY.replace(/\n/g, "<br>")} vip</p></body></html>`;
    await ingestAndProcess([{ raw: eml({ from: `vip@tradeoftheday-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Monday trade", body: `${BODY} vip`, id: "c", html }), inboxId: ids.legacy }]);
    const candidate = await ispyDb((tx) => tx.ispyListCandidate.findFirst({ where: { publisherId: ids.mta, status: "PENDING" } }));
    expect(candidate?.proposedName).toBe("Inner Circle Alerts");
    const preview = await previewRuleOnRecent({ conditions: [{ field: "fromAddress", op: "equals", value: `vip@tradeoftheday-${suffix}.com` }], action: "ROUTE", listId: null, publisherId: ids.mta, publicationId: null });
    expect(preview.matched).toBe(1);
    const approved = await approveCandidate({ candidateId: candidate!.id, name: "Inner Circle", category: "PAID_EDITORIAL", conditions: [{ field: "fromAddress", op: "equals", value: `vip@tradeoftheday-${suffix}.com` }], actorId: ids.org, createListInbox: true });
    expect("error" in approved).toBe(false);
    if ("error" in approved) return;
    expect(approved.moved).toBe(1);
    expect(approved.inbox).toMatch(/^inner-circle(-\d+)?@spy\.test$/);
    const email = await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { subject: "Monday trade", receivedInboxId: ids.legacy } }));
    expect(email?.listId).toBe(approved.listId);
    expect(email?.routeStatus).toBe("ROUTED");
  });

  it("learns a sender's habit from two staff type fixes and applies it to that sender's next email", async () => {
    const { recordTypeFix } = await import("./corrections");
    const { decideCopyType } = await import("./brain");
    const from = `news@habit-${suffix}.com`;
    const body = (topic: string) => Array.from({ length: 40 }, (_, i) => `Note ${i}: today's ${topic} column looks at ${topic} markets and what readers ask about ${topic} ${suffix}`).join("\n");
    const copyOf = async (subject: string) => (await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { fromAddress: from, subject }, select: { copyId: true } })))!.copyId!;
    for (const [i, topic] of ["gold", "oil", "rates"].entries()) await ingestAndProcess([{ raw: eml({ from, to: `legacy-${suffix}@gmail.com`, subject: `Daily ${topic}`, body: body(topic), id: `h${i}` }), inboxId: ids.legacy }]);
    const third = await copyOf("Daily rates");
    const was = (await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: third }, select: { emailType: true } })))!.emailType;
    const target = was === "EDITORIAL" ? "WELCOME" : "EDITORIAL";
    // One fix: no habit yet.
    const gold = await copyOf("Daily gold");
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id: gold }, data: { emailType: target, typeOverridden: true } }));
    await recordTypeFix({ copyId: gold, wasType: was, correctType: target, note: "free daily column", staffId: ids.org });
    await decideCopyType(third);
    expect((await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: third }, select: { emailType: true } })))!.emailType).toBe(was);
    // Two agreeing fixes: the sender's other email follows, marked as learned.
    const oil = await copyOf("Daily oil");
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id: oil }, data: { emailType: target, typeOverridden: true } }));
    await recordTypeFix({ copyId: oil, wasType: was, correctType: target, note: null, staffId: ids.org });
    await decideCopyType(third);
    expect(await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: third }, select: { emailType: true, typeLearned: true } }))).toEqual({ emailType: target, typeLearned: true });
    expect((await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { copyId: third }, select: { emailType: true } })))!.emailType).toBe(target);
    // A brand-new email from the sender comes in with the learned type.
    await ingestAndProcess([{ raw: eml({ from, to: `legacy-${suffix}@gmail.com`, subject: "Daily wheat", body: body("wheat"), id: "h9" }), inboxId: ids.legacy }]);
    expect((await ispyDb((tx) => tx.ispyEmail.findFirst({ where: { fromAddress: from, subject: "Daily wheat" }, select: { emailType: true } })))!.emailType).toBe(target);
  });


  it("restores publications that were filed as lists of a brand, with their lists, mail and inboxes", async () => {
    const { restoreRecordPublications } = await import("./structure");
    const org = await db.organization.create({ data: { name: `${suffix} Banyan Hill`, slug: `bh-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const gsf = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Grey Swan Fraternity`, slug: `gsf-${suffix}`, niche: "finance" } });
    const gsd = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: gsf.id, code: "GSD", name: `${suffix} Grey Swan Daily` } });
    // The state the brief "record = list" filing left: a brand publication holding the record's lists, the record's publication folded away.
    const left = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Banyan Hill`, type: "INTERNAL", linkedOrganizationId: org.id } });
      const folded = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `${suffix} Grey Swan Daily`, linkedBrandId: gsf.id, linkedOrganizationId: org.id, deletedAt: new Date() } });
      const brandPub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: gsf.name, linkedBrandId: gsf.id, linkedOrganizationId: org.id } });
      const free = await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: brandPub.id, name: `${suffix} GSD Free`, linkedCalendarPublicationId: gsd.id } });
      const own = await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: brandPub.id, name: `${suffix} Grey Swan Daily`, linkedCalendarPublicationId: gsd.id } });
      const inbox = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", address: `gsd-own-${suffix}@spy.test`, listId: own.id, publisherId: publisher.id, publicationId: brandPub.id } });
      return { publisher, folded, brandPub, free, own, inbox };
    });
    await ingestAndProcess([{ raw: eml({ from: `daily@gs3-${suffix}.com`, to: `gsd-own-${suffix}@spy.test`, subject: "Swan daily", body: Array.from({ length: 30 }, (_, i) => `Swan ${i} note ${suffix}`).join("\n"), id: "rs2" }), inboxId: left.inbox.id }]);

    expect((await restoreRecordPublications()).restored).toBeGreaterThanOrEqual(1);
    const after = await ispyDb(async (tx) => ({
      folded: await tx.ispyPublication.findUnique({ where: { id: left.folded.id } }),
      brandPub: await tx.ispyPublication.findUnique({ where: { id: left.brandPub.id } }),
      free: await tx.ispyList.findUnique({ where: { id: left.free.id } }),
      own: await tx.ispyList.findUnique({ where: { id: left.own.id } }),
      inbox: await tx.ispyInbox.findUnique({ where: { id: left.inbox.id } }),
      email: await tx.ispyEmail.findFirst({ where: { receivedInboxId: left.inbox.id } }),
      brand: await tx.ispyBrand.findFirst({ where: { linkedBrandId: gsf.id, deletedAt: null } }),
    }));
    // Grey Swan Daily is a publication again (with its record and brand); its list is back under it.
    expect(after.folded).toMatchObject({ deletedAt: null, linkedCalendarPublicationId: gsd.id, brandId: after.brand!.id });
    expect(after.free).toMatchObject({ publicationId: left.folded.id, editorialPubCode: "GSD" });
    // The list made to hold its own mail is dissolved: mail and inbox belong to the publication again.
    expect(after.own?.deletedAt).not.toBeNull();
    expect(after.inbox).toMatchObject({ level: "PUBLICATION", listId: null, publicationId: left.folded.id });
    expect(after.email).toMatchObject({ listId: null, publicationId: left.folded.id });
    // The brand-named publication made then is empty now and goes.
    expect(after.brandPub?.deletedAt).not.toBeNull();
    expect(after.brand).toMatchObject({ publisherId: left.publisher.id, name: gsf.name });
    // Running it again changes nothing here.
    await restoreRecordPublications();
    expect(await ispyDb((tx) => tx.ispyList.findUnique({ where: { id: left.free.id }, select: { publicationId: true } }))).toEqual({ publicationId: left.folded.id });

    await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { receivedInboxId: left.inbox.id }, select: { id: true, copyId: true } });
      await tx.ispyEmail.deleteMany({ where: { id: { in: emails.map((e) => e.id) } } });
      await tx.ispyCopy.deleteMany({ where: { id: { in: emails.map((e) => e.copyId).filter((x): x is string => !!x) } } });
      await tx.ispyInbox.deleteMany({ where: { publisherId: left.publisher.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: left.publisher.id } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("files a health brand's records as publications under Health, its assignments as lists, and a removed publication stays removed", async () => {
    const { provisionMissedPublications } = await import("./provision");
    const { removePublication } = await import("./merge");
    const org = await db.organization.create({ data: { name: `${suffix} MAHA`, slug: `maha-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} MAHA Movie`, slug: `maha-movie-${suffix}`, niche: "health" } });
    const cal = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "MHD", dedicatedCode: "MHDD", name: `${suffix} MAHA Daily` } });
    await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: brand.id, labelKey: `mhd partners ${suffix}`, label: `MHD Partners ${suffix}`, pubCode: "MHDD" } });
    expect(await provisionMissedPublications()).toBeGreaterThanOrEqual(1);
    const pub = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: cal.id, deletedAt: null }, select: { id: true, name: true, brand: { select: { name: true, linkedBrandId: true } }, publisher: { select: { id: true, feed: true, linkedOrganizationId: true, type: true } }, lists: { select: { name: true, kind: true, dedicatedPubCode: true } } } }));
    expect(pub).toMatchObject({ name: cal.name, brand: { name: brand.name, linkedBrandId: brand.id }, publisher: { feed: "HEALTH", linkedOrganizationId: org.id, type: "INTERNAL" } });
    expect(pub!.lists).toEqual([{ name: `MHD Partners ${suffix}`, kind: "DEDICATED", dedicatedPubCode: "MHDD" }]);
    await removePublication(pub!.id);
    await provisionMissedPublications();
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: cal.id, deletedAt: null } }))).toBe(0);
    await ispyDb(async (tx) => {
      await tx.ispyInbox.deleteMany({ where: { publisherId: pub!.publisher.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: pub!.publisher.id } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("adds a publication to Publication Setup as a free publication of the brand picked", async () => {
    const { addPublicationToSetup, codeFor } = await import("./setup-record");
    expect(codeFor("Tim Sykes Daily")).toBe("TSD");
    const org = await db.organization.create({ data: { name: `${suffix} Banyan Two`, slug: `b2-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Banyan Edge`, slug: `be-${suffix}`, niche: "finance" } });
    await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "TSD", name: "Taken code" } });
    const made = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Banyan Two`, type: "INTERNAL", linkedOrganizationId: org.id } });
      const pub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: "Tim Sykes Daily" } });
      await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: pub.id, name: "TSD Free" } });
      return { publisher, pub };
    });
    expect(await addPublicationToSetup(made.pub.id, brand.id, ids.org)).toMatchObject({ ok: true, code: "TSD2" });
    const record = await t.calendarPublication.findFirst({ where: { brandId: brand.id, code: "TSD2" } });
    expect(record).toMatchObject({ name: "Tim Sykes Daily", tier: "Free", status: "active" });
    for (const fn of pendingAfter.splice(0)) await Promise.resolve(fn()).catch(() => undefined);
    // One publication (the one we had), now linked; its list carries the new code.
    expect(await ispyDb((tx) => tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: record!.id, deletedAt: null }, select: { id: true } }))).toEqual([{ id: made.pub.id }]);
    expect(await ispyDb((tx) => tx.ispyList.findFirst({ where: { publicationId: made.pub.id } }))).toMatchObject({ editorialPubCode: "TSD2", linkedCalendarPublicationId: record!.id });
    await ispyDb((tx) => tx.ispyPublisher.deleteMany({ where: { id: made.publisher.id } }));
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("turns a group into a publisher whose members become its brands, and a publisher into a brand of another", async () => {
    const { foldPublisherIntoBrand } = await import("./merge");
    const made = await ispyDb(async (tx) => {
      const agora = await tx.ispyPublisher.create({ data: { name: `${suffix} Agora`, type: "GROUP" } });
      const oxford = await tx.ispyPublisher.create({ data: { name: `${suffix} The Oxford Group`, type: "GROUP", parentId: agora.id } });
      const mta = await tx.ispyPublisher.create({ data: { name: `${suffix} Monument Traders Alliance`, type: "COMPETITOR", parentId: oxford.id, domains: [`mta-${suffix}.com`] } });
      const totd = await tx.ispyPublication.create({ data: { publisherId: mta.id, name: `${suffix} Trade of the Day` } });
      const club = await tx.ispyPublisher.create({ data: { name: `${suffix} Oxford Club`, type: "COMPETITOR" } });
      const comm = await tx.ispyPublication.create({ data: { publisherId: club.id, name: `${suffix} Oxford Communique` } });
      return { agora, oxford, mta, totd, club, comm };
    });
    await ispyDb(async (tx) => {
      await tx.ispyPublisher.update({ where: { id: made.oxford.id }, data: { type: "COMPETITOR" } });
      await foldPublisherIntoBrand(tx, made.mta.id, made.oxford.id);
      await foldPublisherIntoBrand(tx, made.club.id, made.oxford.id);
    });
    const after = await ispyDb(async (tx) => ({
      brands: await tx.ispyBrand.findMany({ where: { publisherId: made.oxford.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      totd: await tx.ispyPublication.findUnique({ where: { id: made.totd.id } }),
      comm: await tx.ispyPublication.findUnique({ where: { id: made.comm.id } }),
      oxford: await tx.ispyPublisher.findUnique({ where: { id: made.oxford.id } }),
      mta: await tx.ispyPublisher.findUnique({ where: { id: made.mta.id } }),
    }));
    expect(after.brands.map((b) => b.name)).toEqual([`${suffix} Monument Traders Alliance`, `${suffix} Oxford Club`]);
    expect(after.totd).toMatchObject({ publisherId: made.oxford.id, brandId: after.brands[0]!.id });
    expect(after.comm).toMatchObject({ publisherId: made.oxford.id, brandId: after.brands[1]!.id });
    expect(after.oxford).toMatchObject({ parentId: made.agora.id, domains: [`mta-${suffix}.com`] });
    expect(after.mta?.deletedAt).not.toBeNull();
    await ispyDb((tx) => tx.ispyPublisher.deleteMany({ where: { id: { in: [made.agora.id, made.oxford.id, made.mta.id, made.club.id] } } }));
  });

  it("re-checks copies that grouped different emails and moves each send to its own copy", async () => {
    const { resplitCopies } = await import("./copy-repair");
    const a = Array.from({ length: 40 }, (_, i) => `Fact ${i}: lithium supply is tight and prices could double soon ${suffix}`).join("\n");
    const b = Array.from({ length: 40 }, (_, i) => `Point ${i}: the fed meeting next week matters for bond holders ${suffix}`).join("\n");
    await ingestAndProcess([{ raw: eml({ from: `x@split-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Lithium", body: a, id: "sp1" }), inboxId: ids.legacy }]);
    await ingestAndProcess([{ raw: eml({ from: `x@split-${suffix}.com`, to: `legacy-${suffix}@gmail.com`, subject: "Fed", body: b, id: "sp2" }), inboxId: ids.legacy }]);
    const [first, second] = await ispyDb((tx) => tx.ispyEmail.findMany({ where: { fromAddress: `x@split-${suffix}.com` }, orderBy: { receivedAt: "asc" }, select: { id: true, copyId: true, subject: true } }));
    expect(first!.copyId).not.toBe(second!.copyId);
    // What the old matching did: the second email filed under the first email's copy.
    await ispyDb(async (tx) => {
      await tx.ispyEmail.update({ where: { id: second!.id }, data: { copyId: first!.copyId } });
      await tx.ispyCopy.update({ where: { id: first!.copyId! }, data: { sendCount: 2 } });
      await tx.ispySetting.deleteMany({ where: { key: "copyResplit2026_11_29" } });
    });
    let total = 0;
    for (let i = 0; i < 20; i += 1) {
      const r = await resplitCopies(500);
      total += r.moved;
      if (r.done) break;
    }
    expect(total).toBeGreaterThanOrEqual(1);
    const after = await ispyDb((tx) => tx.ispyEmail.findUnique({ where: { id: second!.id }, select: { copyId: true } }));
    expect(after!.copyId).not.toBe(first!.copyId);
    expect(await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: first!.copyId! }, select: { sendCount: true } }))).toEqual({ sendCount: 1 });
  });

  it("shows one Inbox on the Wiki: signup addresses and the latest emails of every type", async () => {
    const { wikiIspy } = await import("./wiki");
    const org = await db.organization.create({ data: { name: `${suffix} Wiki Org`, slug: `wk-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Wiki Brand`, slug: `wkb-${suffix}`, niche: "finance" } });
    const cal = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "WKD", name: `${suffix} Wiki Daily` } });
    const made = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Wiki Org`, type: "INTERNAL", linkedOrganizationId: org.id } });
      const pub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: cal.name, linkedCalendarPublicationId: cal.id, linkedBrandId: brand.id } });
      const inbox = await tx.ispyInbox.create({ data: { provider: "MACHINEMAIL", level: "PUBLICATION", address: `wkd-${suffix}@spy.test`, publisherId: publisher.id, publicationId: pub.id, status: "ACTIVE" } });
      return { publisher, pub, inbox };
    });
    await ingestAndProcess([{ raw: eml({ from: `w@wk-${suffix}.com`, to: `wkd-${suffix}@spy.test`, subject: "Welcome aboard", body: Array.from({ length: 30 }, (_, i) => `Welcome line ${i} for readers ${suffix}`).join("\n"), id: "wk1" }), inboxId: made.inbox.id }]);
    const wiki = await wikiIspy(cal.id);
    expect(wiki?.inboxes).toEqual([expect.objectContaining({ label: "Publication inbox", address: `wkd-${suffix}@spy.test` })]);
    expect(wiki?.emails[0]).toMatchObject({ subject: "Welcome aboard" });
    expect(typeof wiki?.emails[0]?.emailType).toBe("string");
    await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { receivedInboxId: made.inbox.id }, select: { id: true, copyId: true } });
      await tx.ispyEmail.deleteMany({ where: { id: { in: emails.map((e) => e.id) } } });
      await tx.ispyCopy.deleteMany({ where: { id: { in: emails.map((e) => e.copyId).filter((x): x is string => !!x) } } });
      await tx.ispyInbox.deleteMany({ where: { publisherId: made.publisher.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: made.publisher.id } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("writes the Master Brain's map of groups, publishers, brands, publications and lists", async () => {
    const { buildRegistryMarkdown, syncRegistryNotes } = await import("./registry-note");
    const org = await db.organization.create({ data: { name: `${suffix} Map Org`, slug: `map-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const brand = await tenantDb(org.id).brand.create({ data: { organizationId: org.id, name: `${suffix} Map Brand`, slug: `mapb-${suffix}`, niche: "finance" } });
    const cal = await tenantDb(org.id).calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "MAPX", name: `${suffix} Map Daily` } });
    const made = await ispyDb(async (tx) => {
      const group = await tx.ispyPublisher.create({ data: { name: `${suffix} Agora`, type: "GROUP" } });
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Map Publisher`, type: "INTERNAL", parentId: group.id, linkedOrganizationId: org.id } });
      const b = await tx.ispyBrand.create({ data: { publisherId: publisher.id, name: `${suffix} Map Brand`, linkedBrandId: brand.id } });
      const pub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, brandId: b.id, name: `${suffix} Map Daily`, linkedCalendarPublicationId: cal.id } });
      await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: pub.id, name: `${suffix} Map Daily Partners`, kind: "DEDICATED", category: "MARKETING_FILE" } });
      return { group, publisher };
    });
    const { body } = await buildRegistryMarkdown("FINPUB");
    expect(body).toContain(`## ${suffix} Agora (publishing group)`);
    expect(body).toContain(`- Publisher **${suffix} Map Publisher** (Internal · PubCommand organization: ${suffix} Map Org)`);
    expect(body).toContain(`  - Brand **${suffix} Map Brand** (PubCommand brand)`);
    expect(body).toContain(`    - **${suffix} Map Daily** [MAPX]`);
    expect(body).toContain(`      - ${suffix} Map Daily Partners (dedicated,`);
    await syncRegistryNotes();
    expect(await rawPrisma().mainBrainNote.findUnique({ where: { key: "ispy:registry:FINPUB" }, select: { title: true } })).toMatchObject({ title: "iSpy: publishers, brands, publications and lists (FinPub)" });
    await ispyDb((tx) => tx.ispyPublisher.deleteMany({ where: { id: { in: [made.publisher.id, made.group.id] } } }));
    await db.organization.deleteMany({ where: { id: org.id } });
  });
});
