import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { matchMailingsToIspy } from "./ispy-match";
import { mailingsReport, parseMailView } from "./queries";
import { loadSend } from "./send";
import { captureMailings, MAILINGS_SOURCE, relinkMailings } from "./sync";

/** Reporting → Mailings: saving the sheet, replacing a day without losing iSpy matches, linking and matching. Uses far-future dates. */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
const HEAD = "Day(Mail Date),Mailing Subject,Mailing e-List,Mailing Campaign Type,Affiliate,Offer Code,Affiliate (Item),Mailing e-List Type,Clicked % (Delivered),Total Gross Revenue,Mailed,Opened %,Clicked % (Clicks/Opens),Rev / Click,Gross Revenue / M Mailed,Total Opened,Total Clicked (Link)";
const stamp = Date.now().toString(36).toUpperCase().slice(-5);
const PUB = `Mailing Test Publisher ${stamp}`;
const CODE = `MT${stamp}`;
const LIST = `ML${stamp}`;
let csv = "";
const fakeFetch = (async (input: RequestInfo | URL) => (String(input).includes("/export") ? new Response(csv, { status: 200 }) : new Response("no", { status: 404 }))) as typeof fetch;
const line = (date: string, subject: string, elist: string, offer: string, revenue: number, mailed: number) =>
  [date, subject, elist, "Blast", PUB, offer, PUB, "FREE", "0.02", String(revenue), String(mailed), "0.3", "0.06", "$1", "$1", String(Math.round(mailed * 0.3)), "10"].join(",");
let saved: { spreadsheetId: string; enabled: boolean; lastHash: string | null } | null = null;
let publisherId = "";
let publicationId = "";
let listId = "";
let emailId = "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  saved = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: MAILINGS_SOURCE }, select: { spreadsheetId: true, enabled: true, lastHash: true } }));
  await platformTx(async (tx) => {
    await tx.reportSource.update({ where: { id: MAILINGS_SOURCE }, data: { spreadsheetId: "mailings-test-sheet", enabled: true, lastHash: null } });
    const publisher = await tx.ispyPublisher.create({ data: { name: PUB, type: "INTERNAL" } });
    publisherId = publisher.id;
    const publication = await tx.ispyPublication.create({ data: { publisherId, name: `Mailing Test Letter ${stamp}`, code: CODE } });
    publicationId = publication.id;
    const list = await tx.ispyList.create({ data: { publisherId, publicationId, name: `Mailing Test List ${stamp}`, editorialPubCode: null } });
    listId = list.id;
    const email = await tx.ispyEmail.create({
      data: { dedupeKey: `mailings-test-${stamp}`, subject: "Big news inside today", fromAddress: "x@example.com", receivedAt: new Date("2099-03-02T14:00:00Z"), publisherId, publicationId, listId },
    });
    emailId = email.id;
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.mailingSend.deleteMany({ where: { mailDate: { gte: new Date("2099-01-01") } } });
    await tx.salesCapture.deleteMany({ where: { sourceId: MAILINGS_SOURCE, dates: { has: "2099-03-02" } } });
    await tx.ispyEmail.deleteMany({ where: { id: emailId } });
    await tx.ispyList.deleteMany({ where: { publisherId } });
    await tx.ispyPublication.deleteMany({ where: { publisherId } });
    await tx.ispyPublisher.deleteMany({ where: { id: publisherId } });
    if (saved) await tx.reportSource.update({ where: { id: MAILINGS_SOURCE }, data: saved });
  });
});

describe("mailings capture", () => {
  it("saves sends with offer lines, skips an unchanged sheet, replaces a day and keeps matches", async () => {
    csv = [
      HEAD,
      line("03/02/2099", "Big news inside today", `${LIST} - Mailing Test List`, `${CODE} ONE - first offer`, 100, 1000),
      line("03/02/2099", "Big news inside today", `${LIST} - Mailing Test List`, `${CODE} TWO - second offer`, 50, 1000),
      line("03/02/2099", "Another send", `${CODE}DED - Test Dedicated`, `${CODE} ONE - first offer`, 0, 500),
    ].join("\n");
    const first = await captureMailings({ fetchImpl: fakeFetch, trigger: "manual" });
    expect(first).toMatchObject({ status: "SAVED", sends: 2, dates: ["2099-03-02"] });
    expect((await captureMailings({ fetchImpl: fakeFetch })).status).toBe("SKIPPED");

    const sends = await platformTx((tx) => tx.mailingSend.findMany({ where: { mailDate: new Date("2099-03-02") }, include: { offers: true }, orderBy: { mailed: "desc" } }));
    expect(sends.map((s) => [s.listCode, s.mailed, Number(s.revenueCents), s.offers.length, s.publisherId === publisherId])).toEqual([
      [LIST, 1000, 15000, 2, true],
      [`${CODE}DED`, 500, 0, 1, true],
    ]);
    // The list code is not in the registry yet; the dedicated code links its publication.
    expect(sends[0]!.linkStatus).toBe("unmatched");
    expect(sends[1]).toMatchObject({ linkStatus: "linked", publicationId });

    // Staff add the code as the list's synonym: the send links on the next pass, then matches the iSpy email by list.
    await platformTx((tx) => tx.ispyList.update({ where: { id: listId }, data: { synonyms: [LIST] } }));
    expect((await relinkMailings()).linked).toBeGreaterThanOrEqual(1);
    const match = await matchMailingsToIspy({ since: "2099-03-01", until: "2099-03-03" });
    expect(match.auto).toBe(1);
    const linked = await platformTx((tx) => tx.mailingSend.findUniqueOrThrow({ where: { id: sends[0]!.id }, include: { matches: true } }));
    expect(linked).toMatchObject({ listId, linkStatus: "linked" });
    expect(linked.matches).toMatchObject([{ ispyEmailId: emailId, method: "list", status: "auto" }]);

    // Agora's numbers grow: the day is replaced, the send keeps its id (and its match), the vanished send is removed.
    csv = [HEAD, line("03/02/2099", "Big news inside today", `${LIST} - Mailing Test List`, `${CODE} ONE - first offer`, 400, 1000)].join("\n");
    expect((await captureMailings({ fetchImpl: fakeFetch })).status).toBe("SAVED");
    const after = await platformTx((tx) => tx.mailingSend.findMany({ where: { mailDate: new Date("2099-03-02") }, include: { offers: true, matches: true } }));
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: sends[0]!.id, revenueCents: 40000n, listId });
    expect(after[0]!.offers).toHaveLength(1);
    expect(after[0]!.matches).toHaveLength(1);

    // The next morning's window starts after this send: its match is not this pass's to remove.
    csv = [HEAD, line("03/02/2099", "Big news inside today", `${LIST} - Mailing Test List`, `${CODE} ONE - first offer`, 400, 1000), line("03/03/2099", "Nothing alike whatsoever", `${LIST} - Mailing Test List`, `${CODE} ONE - first offer`, 10, 800)].join("\n");
    expect((await captureMailings({ fetchImpl: fakeFetch })).status).toBe("SAVED");
    await matchMailingsToIspy({ since: "2099-03-03", until: "2099-03-03" });
    expect(await platformTx((tx) => tx.mailingIspyMatch.count({ where: { sendId: sends[0]!.id, ispyEmailId: emailId } }))).toBe(1);
  });

  it("keeps an organization in its own market", async () => {
    const send = await platformTx((tx) => tx.mailingSend.findFirstOrThrow({ where: { mailDate: new Date("2099-03-02") } }));
    // The test publisher is not in the Health feed, so its sends are Financial.
    expect(await loadSend(send.id, "financial")).toMatchObject({ id: send.id, market: "financial" });
    expect(await loadSend(send.id, "health")).toBeNull();
    const locked = parseMailView({ mkt: "all", from: "2099-03-01", to: "2099-03-05" }, { market: "health", lockMarket: true });
    expect(locked.filters.market).toBe("health");
    expect((await mailingsReport(locked)).totals.sends).toBe(0);
    const open = parseMailView({ mkt: "all", from: "2099-03-01", to: "2099-03-05" }, { market: "all" });
    expect((await mailingsReport(open)).totals.sends).toBe(2);
  });
});
