import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { mainBrain } from "../main-brain/db";
import { runMailingsTeach } from "./teach";
import { benchmarksKey, listKey, publicationKey } from "./teach-notes";

/** mailings.teach: Send results notes from saved sends. Far-future dates, so the window holds only this test's sends. */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
const stamp = Date.now().toString(36).toUpperCase().slice(-5);
const NOW = new Date("2099-04-10T15:00:00Z"); // window ends Sunday 2099-04-05
let publisherId = "";
let publicationId = "";
let listId = "";
const keys = () => [listKey(listId), publicationKey(publicationId), benchmarksKey("financial"), benchmarksKey("health")];
// Benchmark notes are shared: the test removes only the ones it created.
let hadBenchmarks: string[] = [];

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  hadBenchmarks = (await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { in: [benchmarksKey("financial"), benchmarksKey("health")] } }, select: { key: true } }))).map((n) => n.key);
  await platformTx(async (tx) => {
    publisherId = (await tx.ispyPublisher.create({ data: { name: `Teach Test Publisher ${stamp}`, type: "INTERNAL" } })).id;
    publicationId = (await tx.ispyPublication.create({ data: { publisherId, name: `Teach Test Letter ${stamp}`, code: `TT${stamp}` } })).id;
    listId = (await tx.ispyList.create({ data: { publisherId, publicationId, name: `Teach Test List ${stamp}` } })).id;
    const day = (d: number) => new Date(Date.UTC(2099, 2, d));
    for (const [d, subject, clicks] of [[10, "Strong subject", 600], [17, "Weak subject", 100], [24, "Middle subject", 300]] as const) {
      const send = await tx.mailingSend.create({
        data: { mailDate: day(d), subject, subjectKey: `${subject.toLowerCase()} ${stamp}`, elistRaw: `TT - list`, listCode: `TT${stamp}`, campaignType: "Blast", listType: "FREE", affiliateRaw: "x", mailed: 10_000, opens: 3_000, clicks, revenueCents: 250_000n, publisherId, listId, publicationId, linkStatus: "linked" },
      });
      await tx.mailingOffer.create({ data: { sendId: send.id, offerRaw: `TT${stamp} ONE - offer`, offerCode: `TT${stamp} ONE`, codeKey: `TT${stamp}ONE`, itemAffiliateRaw: "x", itemPublisherId: publisherId, revenueCents: 250_000n } });
    }
  });
});

afterAll(async () => {
  await mainBrain((tx) => tx.mainBrainNote.deleteMany({ where: { key: { in: keys().filter((k) => !hadBenchmarks.includes(k)) } } }));
  await platformTx(async (tx) => {
    await tx.mailingSend.deleteMany({ where: { publisherId } });
    await tx.ispyList.deleteMany({ where: { publisherId } });
    await tx.ispyPublication.deleteMany({ where: { publisherId } });
    await tx.ispyPublisher.deleteMany({ where: { id: publisherId } });
  });
});

describe("mailings.teach", () => {
  it("writes list, publication and benchmark notes, changes nothing on a rerun, and keeps a staff edit", async () => {
    // quietOthers: false leaves every other Send results note in this database alone.
    const first = await runMailingsTeach({ now: NOW, quietOthers: false });
    expect(first.window).toEqual({ start: "2099-01-06", end: "2099-04-05" });
    expect(first.sends).toBe(3);
    expect(first.notes.created + first.notes.updated).toBe(3);

    const notes = await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { in: keys() } }, select: { key: true, title: true, folder: true, niche: true, source: true, body: true } }));
    const list = notes.find((n) => n.key === listKey(listId))!;
    expect(list).toMatchObject({ title: `Send results (list): Teach Test List ${stamp} (TT${stamp})`, folder: `Send results/Teach Test Publisher ${stamp}`, niche: "finance", source: "mailings" });
    expect(list.body.indexOf("Strong subject")).toBeLessThan(list.body.indexOf("Middle subject"));
    expect(list.body).toContain(`[[Send results (publication): Teach Test Letter ${stamp} (TT${stamp})]]`);
    expect(list.body.startsWith("---\nniche: finance\n---")).toBe(true);
    expect(notes.some((n) => n.key === benchmarksKey("financial"))).toBe(true);
    expect(notes.some((n) => n.key === benchmarksKey("health"))).toBe(false);

    expect((await runMailingsTeach({ now: NOW, quietOthers: false })).notes).toMatchObject({ created: 0, updated: 0, unchanged: 3 });

    await mainBrain((tx) => tx.mainBrainNote.update({ where: { key: listKey(listId) }, data: { body: "Staff wrote this.", editedAt: new Date() } }));
    expect((await runMailingsTeach({ now: NOW, quietOthers: false })).notes.kept).toBe(1);
    expect((await mainBrain((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key: listKey(listId) } }))).body).toBe("Staff wrote this.");
  });
});
