import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Publication Setup saves schedule follow-up work with next/server's after(): run it on demand.
const pendingAfter: (() => unknown)[] = [];
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: (fn: () => unknown) => void pendingAfter.push(fn) }));
import { rawPrisma, tenantDb, TenantIsolationError } from "@pubcommand/db";
import { approveCandidate, previewRuleOnRecent } from "./admin";
import { ispyDb } from "./db";
import { ingestAndProcess } from "./pipeline";
import { feedCounts, feedFacets, getCopy, getEmail, listFeed } from "./read";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
delete process.env.ANTHROPIC_API_KEY;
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

  it("merges a set-up duplicate into the publication that has mail, moving its lists and inboxes under the record's brand", async () => {
    const { resolveSetupDuplicates } = await import("./merge");
    const { provisionFromPublicationSetup } = await import("./admin");
    const org = await db.organization.create({ data: { name: `${suffix} Banyan Hill`, slug: `banyan-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const banyan = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Banyan Hill`, slug: `bh-${suffix}`, niche: "finance" } });
    const grey = await t.brand.create({ data: { organizationId: org.id, name: `Grey Swan ${suffix}`, slug: `gs-${suffix}`, niche: "finance" } });
    const live = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: grey.id, code: "GSL", name: `Grey Swan Live ${suffix}` } });
    const daily = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: banyan.id, code: "BHD", name: `Banyan Daily ${suffix}` } });
    // What the iSpy import made: one unlinked publisher holding both publications, with a list inbox that has mail.
    const old = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Banyan Hill Publishing`, type: "COMPETITOR", legacyId: `bh-${suffix}`, domains: [`banyan-${suffix}.com`] } });
      const gsl = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Grey Swan Live ${suffix}` } });
      const bhd = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Banyan Daily ${suffix}` } });
      const list = await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: gsl.id, name: `Grey Swan Live Free ${suffix}` } });
      const inbox = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", address: `gsl-${suffix}@spy.test`, listId: list.id, publisherId: publisher.id, publicationId: gsl.id } });
      const bhList = await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: bhd.id, name: `Banyan Daily Free ${suffix}` } });
      const bhInbox = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", address: `bhd-${suffix}@spy.test`, listId: bhList.id, publisherId: publisher.id, publicationId: bhd.id } });
      return { publisher, gsl, bhd, list, inbox, bhInbox };
    });
    const body = (w: string) => Array.from({ length: 30 }, (_, i) => `Item ${i}: ${w} column on the markets ${suffix}`).join("\n");
    await ingestAndProcess([{ raw: eml({ from: `edit@banyan-${suffix}.com`, to: `gsl-${suffix}@spy.test`, subject: "Grey Swan today", body: body("swan"), id: "gs1" }), inboxId: old.inbox.id }]);
    await ingestAndProcess([{ raw: eml({ from: `edit@banyan-${suffix}.com`, to: `bhd-${suffix}@spy.test`, subject: "Banyan today", body: body("banyan"), id: "bh1" }), inboxId: old.bhInbox.id }]);
    // What an earlier set-up made for Grey Swan: its own publisher and an empty publication with a new inbox.
    const dup = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `Grey Swan ${suffix}`, type: "INTERNAL", isConfirmed: true, linkedOrganizationId: org.id, linkedBrandId: grey.id } });
      const pub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Grey Swan Live ${suffix}`, linkedBrandId: grey.id, linkedOrganizationId: org.id, linkedCalendarPublicationId: live.id } });
      const inbox = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "PUBLICATION", address: `gsl-new-${suffix}@spy.test`, publisherId: publisher.id, publicationId: pub.id } });
      return { publisher, pub, inbox };
    });

    expect(await resolveSetupDuplicates({ brandId: grey.id })).toMatchObject({ publications: 1, inboxesDeleted: 1 });
    const after = await ispyDb(async (tx) => ({
      dup: await tx.ispyPublication.findUnique({ where: { id: dup.pub.id } }),
      gsl: await tx.ispyPublication.findUnique({ where: { id: old.gsl.id } }),
      list: await tx.ispyList.findUnique({ where: { id: old.list.id } }),
      inbox: await tx.ispyInbox.findUnique({ where: { id: old.inbox.id } }),
      newInbox: await tx.ispyInbox.findUnique({ where: { id: dup.inbox.id } }),
      email: await tx.ispyEmail.findFirst({ where: { receivedInboxId: old.inbox.id } }),
      oldPublisher: await tx.ispyPublisher.findUnique({ where: { id: old.publisher.id } }),
    }));
    expect(after.dup?.deletedAt).not.toBeNull();
    // The publication with mail survives, takes the record, and moves to Grey Swan's publisher with its list, inbox and mail.
    expect(after.gsl).toMatchObject({ deletedAt: null, linkedCalendarPublicationId: live.id, linkedBrandId: grey.id, publisherId: dup.publisher.id });
    expect(after.list?.publisherId).toBe(dup.publisher.id);
    expect(after.inbox).toMatchObject({ publisherId: dup.publisher.id, status: "ACTIVE" });
    // The duplicate's inbox never received mail: deleted. The inbox with mail keeps working.
    expect(after.newInbox).toBeNull();
    expect(after.email).toMatchObject({ publisherId: dup.publisher.id, publicationId: old.gsl.id, sendKind: "INTERNAL" });
    expect(after.oldPublisher?.deletedAt).toBeNull();

    // Setting up Banyan Daily now reuses the imported publication: no copy, no new inbox.
    const made = await provisionFromPublicationSetup({ organizationId: org.id, brandId: banyan.id, calendarPublicationId: daily.id, name: `Banyan Daily ${suffix}`, niche: "finance" });
    expect(made).toMatchObject({ publicationId: old.bhd.id, reused: true, inbox: null });
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { name: `Banyan Daily ${suffix}`, deletedAt: null } }))).toBe(1);
    // The imported publisher is now linked to the brand with its name, not Grey Swan.
    expect(await ispyDb((tx) => tx.ispyPublisher.findUnique({ where: { id: old.publisher.id } }))).toMatchObject({ linkedBrandId: banyan.id, type: "INTERNAL" });

    await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { receivedInboxId: { in: [old.inbox.id, old.bhInbox.id] } }, select: { id: true, copyId: true } });
      await tx.ispyEmail.deleteMany({ where: { id: { in: emails.map((e) => e.id) } } });
      await tx.ispyCopy.deleteMany({ where: { id: { in: emails.map((e) => e.copyId).filter((x): x is string => !!x) } } });
      await tx.ispyInbox.deleteMany({ where: { id: { in: [old.inbox.id, old.bhInbox.id, dup.inbox.id] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [old.publisher.id, dup.publisher.id] } } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("takes in a health brand's new publications under Health, even without the iSpy app and when the save hook was missed", async () => {
    const { provisionMissedPublications } = await import("./provision");
    const org = await db.organization.create({ data: { name: `${suffix} MAHA`, slug: `maha-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} MAHA Movie`, slug: `maha-movie-${suffix}`, niche: "health" } });
    const cal = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "MHD", dedicatedCode: "MHDD", name: `${suffix} MAHA Daily` } });
    expect(await provisionMissedPublications()).toBeGreaterThanOrEqual(1);
    const pub = await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { linkedCalendarPublicationId: cal.id }, select: { id: true, publisher: { select: { id: true, feed: true, type: true, linkedBrandId: true } } } }));
    expect(pub?.publisher).toMatchObject({ feed: "HEALTH", type: "INTERNAL", linkedBrandId: brand.id });
    // Already taken in: a second sweep does nothing for it.
    await provisionMissedPublications();
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: cal.id } }))).toBe(1);
    await ispyDb(async (tx) => {
      await tx.ispyInbox.deleteMany({ where: { publisherId: pub!.publisher.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: pub!.publisher.id } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("turns list assignments into lists, merges by hand, and a removed publication stays removed", async () => {
    const { syncAssignedLists } = await import("./assigned-lists");
    const { mergePublications, removePublication } = await import("./merge");
    const { provisionMissedPublications } = await import("./provision");
    const org = await db.organization.create({ data: { name: `${suffix} Health Co`, slug: `hco-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Health Co`, slug: `hco-b-${suffix}`, niche: "health" } });
    const cal = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "HCD", dedicatedCode: "HCDD", name: `${suffix} Health Daily` } });
    await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: brand.id, labelKey: `hcd free ${suffix}`, label: `HCD Free ${suffix}`, pubCode: "HCD" } });
    await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: brand.id, labelKey: `hcd partners ${suffix}`, label: `HCD Partners ${suffix}`, pubCode: "HCDD" } });
    await provisionMissedPublications();
    const pub = (await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { linkedCalendarPublicationId: cal.id }, select: { id: true, publisherId: true } })))!;
    // Provisioning already synced the assignments; a second sync adds nothing.
    expect(await syncAssignedLists({ brandId: brand.id })).toEqual({ added: 0, linked: 0 });
    const lists = await ispyDb((tx) => tx.ispyList.findMany({ where: { publicationId: pub.id, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true, editorialPubCode: true, dedicatedPubCode: true, linkedCalendarPublicationId: true } }));
    expect(lists).toEqual([
      { name: `HCD Free ${suffix}`, editorialPubCode: "HCD", dedicatedPubCode: null, linkedCalendarPublicationId: cal.id },
      { name: `HCD Partners ${suffix}`, editorialPubCode: null, dedicatedPubCode: "HCDD", linkedCalendarPublicationId: cal.id },
    ]);

    // An older publication with mail (named differently) exists: staff merge the new one into it.
    const older = await ispyDb(async (tx) => {
      const p = await tx.ispyPublication.create({ data: { publisherId: pub.publisherId, name: `${suffix} The Health Daily Letter` } });
      const l = await tx.ispyList.create({ data: { publisherId: pub.publisherId, publicationId: p.id, name: `HCD Free ${suffix}` } });
      const i = await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", address: `hcd-old-${suffix}@spy.test`, listId: l.id, publisherId: pub.publisherId, publicationId: p.id } });
      return { p, l, i };
    });
    await ingestAndProcess([{ raw: eml({ from: `news@hco-${suffix}.com`, to: `hcd-old-${suffix}@spy.test`, subject: "Health today", body: Array.from({ length: 30 }, (_, i) => `Tip ${i} on health ${suffix}`).join("\n"), id: "hc1" }), inboxId: older.i.id }]);
    expect(await mergePublications(pub.id, older.p.id, null)).toMatchObject({ ok: true });
    const merged = await ispyDb(async (tx) => ({
      older: await tx.ispyPublication.findUnique({ where: { id: older.p.id } }),
      lists: await tx.ispyList.findMany({ where: { publicationId: older.p.id, deletedAt: null }, select: { id: true, name: true, linkedCalendarPublicationId: true } }),
    }));
    expect(merged.older).toMatchObject({ linkedCalendarPublicationId: cal.id, deletedAt: null });
    // The same-named list is one list (the one with mail), now linked to the record.
    expect(merged.lists.map((l) => l.name).sort()).toEqual([`HCD Free ${suffix}`, `HCD Partners ${suffix}`]);
    expect(merged.lists.find((l) => l.name === `HCD Free ${suffix}`)).toMatchObject({ id: older.l.id, linkedCalendarPublicationId: cal.id });

    // Removing it from iSpy keeps it removed: the sweep does not add it back.
    await removePublication(older.p.id);
    await provisionMissedPublications();
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: cal.id, deletedAt: null } }))).toBe(0);

    await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { receivedInboxId: older.i.id }, select: { id: true, copyId: true } });
      await tx.ispyEmail.deleteMany({ where: { id: { in: emails.map((e) => e.id) } } });
      await tx.ispyCopy.deleteMany({ where: { id: { in: emails.map((e) => e.copyId).filter((x): x is string => !!x) } } });
      await tx.ispyInbox.deleteMany({ where: { publisherId: pub.publisherId } });
      await tx.ispyPublisher.deleteMany({ where: { id: pub.publisherId } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("makes a publication a list of another, sets the list up in the organization, and shows its inbox on the Wiki", async () => {
    const { makeListOf } = await import("./merge");
    const { wikiIspy } = await import("./wiki");
    const { provisionMissedPublications } = await import("./provision");
    const org = await db.organization.create({ data: { name: `${suffix} Swan Org`, slug: `swan-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Grey Swan`, slug: `gsw-${suffix}`, niche: "finance" } });
    const gsf = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "GSF", name: `${suffix} Grey Swan Fraternity` } });
    const gsd = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "GSD", name: `${suffix} Grey Swan Daily` } });
    const made = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Grey Swan`, type: "INTERNAL", linkedOrganizationId: org.id, linkedBrandId: brand.id } });
      const fraternity = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `${suffix} Grey Swan Fraternity`, linkedBrandId: brand.id, linkedOrganizationId: org.id, linkedCalendarPublicationId: gsf.id } });
      const daily = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `${suffix} Grey Swan Daily`, linkedBrandId: brand.id, linkedOrganizationId: org.id, linkedCalendarPublicationId: gsd.id } });
      const inbox = await tx.ispyInbox.create({ data: { provider: "MACHINEMAIL", level: "PUBLICATION", address: `gsd-${suffix}@spy.test`, publisherId: publisher.id, publicationId: daily.id, status: "ACTIVE" } });
      return { publisher, fraternity, daily, inbox };
    });
    await ingestAndProcess([{ raw: eml({ from: `daily@gs-${suffix}.com`, to: `gsd-${suffix}@spy.test`, subject: "Swan today", body: Array.from({ length: 30 }, (_, i) => `Swan ${i} market ${suffix}`).join("\n"), id: "gsd1" }), inboxId: made.inbox.id }]);

    expect(await makeListOf(made.daily.id, made.fraternity.id, null)).toMatchObject({ ok: true });
    const after = await ispyDb(async (tx) => ({
      daily: await tx.ispyPublication.findUnique({ where: { id: made.daily.id } }),
      list: await tx.ispyList.findFirst({ where: { publicationId: made.fraternity.id, deletedAt: null } }),
      inbox: await tx.ispyInbox.findUnique({ where: { id: made.inbox.id } }),
      email: await tx.ispyEmail.findFirst({ where: { receivedInboxId: made.inbox.id } }),
    }));
    expect(after.daily?.deletedAt).not.toBeNull();
    expect(after.list).toMatchObject({ name: `${suffix} Grey Swan Daily`, linkedCalendarPublicationId: gsd.id, editorialPubCode: "GSD" });
    expect(after.inbox).toMatchObject({ level: "LIST", listId: after.list!.id, publicationId: made.fraternity.id, status: "ACTIVE" });
    expect(after.email).toMatchObject({ listId: after.list!.id, publicationId: made.fraternity.id });
    // Set up in the organization too: a list assignment from the list's name to its record's code.
    expect(await t.calendarListMapping.findFirst({ where: { brandId: brand.id, labelKey: `${suffix} grey swan daily` } })).toMatchObject({ pubCode: "GSD" });
    // Grey Swan Daily's record is held by the list: the sweep does not add it back as a publication.
    await provisionMissedPublications();
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: gsd.id, deletedAt: null } }))).toBe(0);
    // Its Wiki page shows the inbox address and what arrived there.
    const wiki = await wikiIspy(gsd.id);
    expect(wiki?.inbox?.inboxes[0]).toMatchObject({ address: `gsd-${suffix}@spy.test` });
    expect(wiki?.inbox?.emails[0]?.subject).toBe("Swan today");

    await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { receivedInboxId: made.inbox.id }, select: { id: true, copyId: true } });
      await tx.ispyEmail.deleteMany({ where: { id: { in: emails.map((e) => e.id) } } });
      await tx.ispyCopy.deleteMany({ where: { id: { in: emails.map((e) => e.copyId).filter((x): x is string => !!x) } } });
      await tx.ispyInbox.deleteMany({ where: { publisherId: made.publisher.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: made.publisher.id } });
    });
    await db.organization.deleteMany({ where: { id: org.id } });
  });

  it("adds a list to Publication Setup as a free publication of its brand, without a second iSpy publication", async () => {
    const { addListToPublicationSetup, codeFor } = await import("./setup-record");
    expect(codeFor("Tim Sykes Daily")).toBe("TSD");
    const org = await db.organization.create({ data: { name: `${suffix} Banyan Two`, slug: `b2-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: `${suffix} Banyan Edge`, slug: `be-${suffix}`, niche: "finance" } });
    await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "TSD", name: "Taken code" } });
    const made = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `${suffix} Banyan Edge`, type: "INTERNAL", linkedOrganizationId: org.id, linkedBrandId: brand.id } });
      const pub = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `${suffix} Edge Main`, linkedBrandId: brand.id, linkedOrganizationId: org.id } });
      const list = await tx.ispyList.create({ data: { publisherId: publisher.id, publicationId: pub.id, name: "Tim Sykes Daily" } });
      return { publisher, pub, list };
    });
    const result = await addListToPublicationSetup(made.list.id, ids.org);
    expect(result).toMatchObject({ ok: true, code: "TSD2" });
    const record = await t.calendarPublication.findFirst({ where: { brandId: brand.id, code: "TSD2" } });
    expect(record).toMatchObject({ name: "Tim Sykes Daily", tier: "Free", status: "active" });
    expect(await ispyDb((tx) => tx.ispyList.findUnique({ where: { id: made.list.id }, select: { linkedCalendarPublicationId: true } }))).toEqual({ linkedCalendarPublicationId: record!.id });
    // Set-up's follow-up runs: the list stands for the record, so no separate publication appears.
    for (const fn of pendingAfter.splice(0)) await Promise.resolve(fn()).catch(() => undefined);
    expect(await ispyDb((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: record!.id } }))).toBe(0);
    // And it is set up in the brand's list assignments.
    expect(await t.calendarListMapping.findFirst({ where: { brandId: brand.id, labelKey: "tim sykes daily" } })).toMatchObject({ pubCode: "TSD2" });
    expect(await addListToPublicationSetup(made.list.id, ids.org)).toMatchObject({ error: expect.stringContaining("already") });

    await ispyDb((tx) => tx.ispyPublisher.deleteMany({ where: { id: made.publisher.id } }));
    await db.organization.deleteMany({ where: { id: org.id } });
  });
});
