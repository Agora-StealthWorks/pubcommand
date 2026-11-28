import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
});
