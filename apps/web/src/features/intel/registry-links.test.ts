import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * iSpy captures (Intel) use the standard Publications records: an email's experts link to registry gurus and its
 * sender to a registry list, by id; unmatched names create nothing (no intel_entities of kind expert or list, no
 * competitor rows); publisher names, filters and the radar read the registry publisher through its id. Creates its
 * own organization and registry (no seed data). The AI is never called.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
delete process.env.OPENROUTER_API_KEY;
vi.mock("next/server", () => ({ after: () => undefined }));

const { storeEmails, computeRadar } = await import("./server");
const { backfillAllRegistryLinks, linkEmail, registryUses, entitiesFor } = await import("./registry");
const { emailPublisherOptions, inboxWhere, listInbox, readFilters } = await import("./data");
const { clearRegistryCache } = await import("../promo-model/registry-links");

const sfx = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", rival: "", letter: "", list: "", editor: "", helper: "" };
const WEEK = new Date("2026-11-16T00:00:00Z");

function raw(from: string, fromName: string, subject: string) {
  return {
    messageId: `<${subject}-${sfx}@x>`,
    dedupeKey: `rl-${subject}-${sfx}`,
    subject,
    fromName,
    fromAddress: from,
    toAddress: null,
    receivedAt: new Date("2026-11-17T12:00:00Z"),
    htmlBody: null,
    textBody: "Body text",
    snippet: "Body",
    links: [],
    landingUrl: null,
    headers: {},
    raw: new Uint8Array([1, 2, 3]),
  };
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `rl-${sfx}`, name: "Intel registry test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `RL ${sfx}`, slug: `rl-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "RL Brand", slug: `rl-${sfx}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
  await platformTx(async (tx) => {
    const rival = await tx.ispyPublisher.create({ data: { name: `RL Rival ${sfx}`, type: "COMPETITOR", domains: [`rival-${sfx}.example`] } });
    const letter = await tx.ispyPublication.create({ data: { publisherId: rival.id, name: `RL Letter ${sfx}` } });
    const list = await tx.ispyList.create({ data: { publisherId: rival.id, publicationId: letter.id, name: `RL Daily ${sfx}`, synonyms: [`RL Alerts ${sfx}`] } });
    const editor = await tx.ispyGuru.create({ data: { name: `Jane Editor ${sfx}`, aliases: [`J. Editor ${sfx}`], publisherId: rival.id } });
    const helper = await tx.ispyGuru.create({ data: { name: `Sam Helper ${sfx}`, publisherId: rival.id } });
    await tx.$executeRaw`INSERT INTO ispy_guru_publications (guru_id, publication_id, role) VALUES (${editor.id}::uuid, ${letter.id}::uuid, 'editor'), (${helper.id}::uuid, ${letter.id}::uuid, 'contributor')`;
    Object.assign(ids, { rival: rival.id, letter: letter.id, list: list.id, editor: editor.id, helper: helper.id });
  });
  clearRegistryCache();
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.editor, ids.helper] } } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.rival } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("Intel → Publications registry", () => {
  let emailId = "";
  let strayId = "";

  it("stores an email with its registry publisher and list; creates no competitor or list entry", async () => {
    const stored = await storeEmails({
      organizationId: ids.org,
      brandId: ids.brand,
      actorId: null,
      source: "paste",
      emails: [raw(`news@rival-${sfx}.example`, `RL Alerts ${sfx}`, "one"), raw(`hello@stranger-${sfx}.example`, "Brand New Sender", "two")],
    });
    expect(stored.added).toBe(2);
    [emailId, strayId] = stored.ids as [string, string];
    const email = await tenantDb(ids.org).intelEmail.findFirst({ where: { id: emailId } });
    expect(email).toMatchObject({ ispyPublisherId: ids.rival, ispyListId: ids.list, competitorId: null });
    expect(email!.registryLinkedAt).not.toBeNull();
    const stray = await tenantDb(ids.org).intelEmail.findFirst({ where: { id: strayId } });
    expect(stray).toMatchObject({ ispyPublisherId: null, ispyListId: null });
    expect(await tenantDb(ids.org).intelEntity.count({ where: { brandId: ids.brand } })).toBe(0);
    expect(await tenantDb(ids.org).intelCompetitor.count({ where: { brandId: ids.brand } })).toBe(0);
  });

  it("links extracted experts to registry gurus (editors only); unmatched names stay text and create nothing", async () => {
    await tenantDb(ids.org).intelEmail.updateMany({
      where: { id: emailId },
      data: { extractionStatus: "DONE", extraction: { type: "promo", experts: [`J. Editor ${sfx}`, `Sam Helper ${sfx}`, "Nobody Known"], topics: ["gold"], angles: [], headline: "Gold now" } },
    });
    await linkEmail(ids.org, ids.brand, emailId);
    const email = await tenantDb(ids.org).intelEmail.findFirst({ where: { id: emailId } });
    expect(email!.ispyGuruIds).toEqual([ids.editor]);
    const kinds = await tenantDb(ids.org).intelEntity.findMany({ where: { brandId: ids.brand }, select: { kind: true, name: true } });
    expect(kinds).toEqual([{ kind: "topic", name: "gold" }]);
    const entities = await entitiesFor(ids.org, { emailId });
    expect(entities.expert).toEqual([{ id: ids.editor, name: `Jane Editor ${sfx}` }]);
    expect(entities.list).toEqual([{ id: ids.list, name: `RL Daily ${sfx}` }]);
    expect(entities.unmatchedExperts.sort()).toEqual(["Nobody Known", `Sam Helper ${sfx}`].sort());
  });

  it("filters and counts by registry gurus and lists", async () => {
    const byGuru = await tenantDb(ids.org).intelEmail.findMany({ where: inboxWhere(ids.brand, readFilters({ expert: ids.editor })), select: { id: true } });
    expect(byGuru.map((row) => row.id)).toEqual([emailId]);
    const byList = await tenantDb(ids.org).intelEmail.findMany({ where: inboxWhere(ids.brand, readFilters({ list: ids.list })), select: { id: true } });
    expect(byList.map((row) => row.id)).toEqual([emailId]);
    expect(await registryUses(ids.org, ids.brand, "expert")).toEqual([{ id: ids.editor, name: `Jane Editor ${sfx}`, publisher: `RL Rival ${sfx}`, publication: null, count: 1 }]);
    expect((await registryUses(ids.org, ids.brand, "list")).map((row) => [row.id, row.count])).toEqual([[ids.list, 1]]);
  });

  it("reads the publisher's name from the registry record, not the copied text", async () => {
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.rival }, data: { name: `RL Renamed ${sfx}` } }));
    clearRegistryCache();
    expect(await emailPublisherOptions(ids.org, ids.brand)).toEqual([{ id: ids.rival, name: `RL Renamed ${sfx}` }]);
    const inbox = await listInbox(ids.org, ids.brand, readFilters({}));
    expect(inbox.rows.find((row) => row.id === emailId)!.names.publisher).toBe(`RL Renamed ${sfx}`);
    const radar = await computeRadar(ids.org, ids.brand, WEEK);
    const group = radar.competitors.find((g) => g.competitorId === ids.rival)!;
    expect(group.name).toBe(`RL Renamed ${sfx}`);
    // The radar's experts are the registry gurus, by their registry name, then the names not in the registry, marked
    // (a contributor-only guru is not matched).
    expect(group.promos[0]!.experts).toEqual([`Jane Editor ${sfx}`, `Sam Helper ${sfx} (not in Publications)`, "Nobody Known (not in Publications)"]);
  });

  it("the scheduled backfill links captures no Gmail sync touched (any brand)", async () => {
    const db = tenantDb(ids.org);
    await db.intelEmail.updateMany({ where: { brandId: ids.brand }, data: { registryLinkedAt: null } });
    const linked = await backfillAllRegistryLinks();
    expect(linked).toBeGreaterThan(0);
    expect(await db.intelEmail.count({ where: { brandId: ids.brand, deletedAt: null, registryLinkedAt: null } })).toBe(0);
  });
});
