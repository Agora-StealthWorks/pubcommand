import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "../agents/context";

/**
 * No promo without a publisher and a guru (docs/PROMO-MODEL.md "Publisher and guru are required"): the upload server
 * action refuses before saving anything, and saves the chosen links (set by staff) with an audited create; the agent
 * tool that creates promos (ispy_send_to_analyzer) refuses without publisher_id and guru_ids. Creates its own
 * organization, registry and user (no seed data). The AI is never called (the analysis runs in `after`, not run here).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("next/server", () => ({ after: () => undefined }));

const ids = { plan: "", org: "", brand: "", user: "", publisher: "", publication: "", editor: "", contributor: "", otherGuru: "" };
vi.mock("./guard", () => ({
  promoAction: async () => ({ resolved: { id: ids.org, slug: `cp-${sfx}` }, brand: { id: ids.brand, name: "Test Trader" }, auth: { user: { id: ids.user } } }),
}));

const { createPromo } = await import("./actions");
const { clearRegistryCache } = await import("../promo-model/registry-links");
const { ISPY_TOOLS } = await import("../agents/ispy-tools");

const sfx = randomBytes(4).toString("hex");
const db = rawPrisma();
const COPY = `Dear Reader, a forgotten company is about to change how America buys power ${sfx}. ${"Here is why. ".repeat(20)}`;

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  return f;
}
async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return e.message;
    throw e;
  }
  throw new Error("expected a redirect");
}
const promosNow = () => tenantDb(ids.org).promo.findMany({ where: { brandId: ids.brand }, include: { guruLinks: true } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `cp-${sfx}`, name: "Create promo test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `CP ${sfx}`, slug: `cp-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `cp-${sfx}`, niche: "finance" } });
  const user = await db.user.create({ data: { email: `cp-${sfx}@example.com`, name: "Uploader" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
  await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `CP house ${sfx}`, type: "INTERNAL", linkedOrganizationId: org.id } });
    const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `CP letter ${sfx}`, code: `CP${sfx.toUpperCase()}` } });
    const editor = await tx.ispyGuru.create({ data: { name: `CP editor ${sfx}`, publisherId: publisher.id } });
    const contributor = await tx.ispyGuru.create({ data: { name: `CP analyst ${sfx}`, publisherId: publisher.id } });
    const otherGuru = await tx.ispyGuru.create({ data: { name: `CP other ${sfx}`, publisherId: publisher.id } });
    // One editor and one contributor: picking the publication brings its only editor.
    await tx.$executeRaw`INSERT INTO ispy_guru_publications (guru_id, publication_id, role) VALUES (${editor.id}::uuid, ${publication.id}::uuid, 'editor'), (${contributor.id}::uuid, ${publication.id}::uuid, 'contributor')`;
    Object.assign(ids, { publisher: publisher.id, publication: publication.id, editor: editor.id, contributor: contributor.id, otherGuru: otherGuru.id });
  });
  clearRegistryCache();
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.editor, ids.contributor, ids.otherGuru] } } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("the upload server action (createPromo)", () => {
  it("refuses a promo with no publisher, saving nothing", async () => {
    const url = await redirectOf(createPromo(form({ pasted: COPY, title: "No publisher", guruId: ids.otherGuru })));
    expect(decodeURIComponent(url)).toMatch(/^\/promo-studio\/new\?error=Choose the promo's publisher/);
    expect(await promosNow()).toEqual([]);
  });

  it("refuses a promo with a publisher but no guru, saving nothing", async () => {
    const url = await redirectOf(createPromo(form({ pasted: COPY, title: "No guru", publisherId: ids.publisher })));
    expect(decodeURIComponent(url)).toMatch(/error=Choose at least one guru/);
    // Ids outside the registry do not count.
    const fake = await redirectOf(createPromo(form({ pasted: COPY, title: "Fake guru", publisherId: ids.publisher, guruId: "00000000-0000-4000-8000-000000000000" })));
    expect(decodeURIComponent(fake)).toMatch(/error=Choose at least one guru/);
    expect(await promosNow()).toEqual([]);
  });

  it("a publication brings its publisher and its only editor; the links are saved as set by staff and audited", async () => {
    const url = await redirectOf(createPromo(form({ pasted: COPY, title: `Linked ${sfx}`, publicationId: ids.publication })));
    const [made] = await promosNow();
    expect(url).toBe(`/promo-studio/${made!.id}`);
    expect(made).toMatchObject({ publisherRefId: ids.publisher, publicationRefId: ids.publication, registryLinkSource: "staff" });
    expect(made!.guruLinks.map((g) => [g.guruId, g.role])).toEqual([[ids.editor, "guru"]]);
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "promo.created", targetId: made!.id } });
    expect(audit).toMatchObject({ targetType: "promo", metadata: { publisherId: ids.publisher, publicationId: ids.publication, gurus: 1 } });
  });

  it("chosen gurus win over the publication's editor", async () => {
    await redirectOf(createPromo(form({ pasted: COPY, title: `Chosen ${sfx}`, publisherId: ids.publisher, guruId: [ids.otherGuru, ids.contributor] })));
    const made = (await promosNow()).find((p) => p.title === `Chosen ${sfx}`)!;
    expect(made.guruLinks.map((g) => g.guruId).sort()).toEqual([ids.otherGuru, ids.contributor].sort());
  });
});

describe("agent tools that create promos", () => {
  const send = ISPY_TOOLS.find((t) => t.name === "ispy_send_to_analyzer")!;
  const ctx = {
    scope: "platform",
    level: "platform_admin",
    effects: ["read", "write", "delete", "admin"],
    organization: { id: "00000000-0000-4000-8000-000000000001", slug: "pubcommand-console", name: "Console" },
    brands: [{ id: "00000000-0000-4000-8000-000000000002", name: "PubCommand", slug: "pubcommand" }],
    agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "u" },
  } as unknown as AgentContext;
  const item = "00000000-0000-4000-8000-0000000000aa";

  it("ispy_send_to_analyzer requires publisher_id and guru_ids and refuses before creating anything", async () => {
    expect(send.description).toMatch(/publisher_id and guru_ids/);
    await expect(send.run(ctx, { target: "promo", id: item })).rejects.toThrow(/publisher.*Pass publisher_id and guru_ids/);
    await expect(send.run(ctx, { target: "promo", id: item, publisher_id: ids.publisher, guru_ids: [] })).rejects.toThrow(/at least one guru/);
    const sent = await platformTx((tx) => tx.promo.count({ where: { source: `ispy-promo:${item}` } }));
    expect(sent).toBe(0);
  });

  it("an item sent before needs no publisher or guru (it returns the first promo, nothing new is created)", async () => {
    const [promo] = await promosNow();
    const again = "00000000-0000-4000-8000-0000000000bb";
    await tenantDb(ids.org).ispyAnalyzerSend.create({ data: { organizationId: ids.org, targetType: "PROMO", targetId: again, promoId: promo!.id, createdById: ids.user } });
    const sentBefore = { ...ctx, organization: { id: ids.org, slug: `cp-${sfx}`, name: "CP" } } as unknown as AgentContext;
    // Past the publisher and guru check: it stops later, at the (made-up) console brand of this test.
    await expect(send.run(sentBefore, { target: "promo", id: again })).rejects.toThrow(/console workspace brand was not found/);
  });
});
