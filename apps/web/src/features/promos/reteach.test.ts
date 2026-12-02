import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import { SAMPLE_ANSWER } from "../../../../../modules/promo-studio/fixtures";
import { buildStored } from "../../../../../modules/promo-studio/stored";

/**
 * The no-AI re-teach of promo Brain notes against the local database: it rebuilds a promo's notes from its stored
 * analysis and current registry links (the "Publications registry:" line), upserts by the same sourceRef (never a
 * duplicate), writes nothing in a dry run or when nothing changed, keeps notes staff edited, skips promos without an
 * analysis, runs after a link change, and never calls the AI. Creates its own organization, registry records and promos.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const aiCalls = vi.fn();
vi.mock("@pubcommand/ai", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const spy = (name: string) => (...args: unknown[]) => {
    aiCalls(name, ...args);
    throw new Error(`AI called: ${name}`);
  };
  return { ...real, runStructured: spy("runStructured"), runText: spy("runText"), streamText: spy("streamText"), runChat: spy("runChat") };
});

const { reteachAction, reteachPromoNotes } = await import("./reteach");
const { clearRegistryCache, linkPromoRegistry, linksChanged, emptyLinkCounts } = await import("../promo-model/registry-links");
const { JOBS } = await import("@/jobs");

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { org: "", plan: "", brand: "", user: "", publisher: "", publication: "", guru: "", analysed: "", bare: "", relink: "" };

const notesOf = (promoId: string) =>
  tenantDb(ids.org).knowledgePage.findMany({ where: { sourceRef: { in: [`promo:${promoId}`, `promo-intel:${promoId}`, `promo-copy:${promoId}`] } }, orderBy: { sourceRef: "asc" } });

describe("re-teach promo Brain notes (no AI)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rt-${suffix}`, name: "Reteach test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RT ${suffix}`, slug: `rt-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Reteach Trader", slug: `rt-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `rt-${suffix}@example.test`, name: "Staff Editor" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, user: user.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Reteach House ${S}`, type: "COMPETITOR" } })).id;
      ids.publication = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Reteach Daily ${S}`, code: `R${S.slice(0, 5)}`, funnel: "front_end" } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Reteach Guru ${S}`, publisherId: ids.publisher } })).id;
      await tx.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.publication, role: "editor" } });
    });
    clearRegistryCache();
    const t = tenantDb(org.id);
    const stored = buildStored({ raw: SAMPLE_ANSWER, finished: true, visual: false, matches: [] });
    const copy = "Dear reader, this is the promo copy. ".repeat(20);
    const make = async (key: string, data: Record<string, unknown>, analysed: boolean) => {
      const promo = await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `${key} ${suffix}`, sourceText: copy, analysisStatus: analysed ? "DONE" : "NONE", ...data } });
      if (analysed) {
        await t.promoAnalysis.create({ data: { organizationId: org.id, promoId: promo.id, version: 1, model: "test", result: stored as unknown as Prisma.InputJsonValue, createdAt: new Date("2026-11-20T12:00:00Z") } });
      }
      return promo.id;
    };
    ids.analysed = await make("analysed", { publisherRefId: ids.publisher, publicationRefId: ids.publication, registryLinkSource: "auto", guruLinks: { create: [{ organizationId: org.id, guruId: ids.guru, source: "auto" }] } }, true);
    ids.bare = await make("bare", {}, false);
    // Linked from its legacy text by the link step (pub code in the product field).
    ids.relink = await make("relink", { product: `r${S.slice(0, 5)}` }, true);
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    await platformTx(async (tx) => {
      await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: `learned:${ids.org}:` } } });
      await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
    clearRegistryCache();
  });

  it("decides per note: write, unchanged, kept (edited or deleted by staff), absent", () => {
    const note = { sourceRef: "promo:x", title: "T", body: "B", folder: "Promo reviews" };
    const row = { sourceRef: "promo:x", title: "T", body: "B", folder: "Promo reviews", deletedAt: null, updatedById: null };
    expect(reteachAction(undefined, note)).toBe("write");
    expect(reteachAction(undefined, note, { createMissing: false })).toBe("absent");
    expect(reteachAction(row, note)).toBe("unchanged");
    expect(reteachAction({ ...row, body: "old" }, note)).toBe("write");
    expect(reteachAction({ ...row, body: "old", updatedById: "u" }, note)).toBe("kept");
    expect(reteachAction({ ...row, deletedAt: new Date() }, note)).toBe("kept");
    expect(linksChanged(emptyLinkCounts())).toBe(false);
    expect(linksChanged({ ...emptyLinkCounts(), publicationsLinked: 1 })).toBe(true);
  });

  it("dry run counts the notes it would write and writes nothing", async () => {
    const dry = await reteachPromoNotes({ promoIds: [ids.analysed, ids.bare] }, { dryRun: true });
    // Promos with no analysis are not read at all (the query keeps analysed promos of live organizations).
    expect(dry).toMatchObject({ dryRun: true, promos: 1, skippedNoAnalysis: 0, unchanged: 0, kept: 0, failed: 0 });
    expect(dry.changed).toBeGreaterThanOrEqual(2);
    expect(await notesOf(ids.analysed)).toHaveLength(0);
  });

  it("writes the notes with the registry links, then upserts the same keys without duplicates", async () => {
    const first = await reteachPromoNotes({ promoIds: [ids.analysed] }, { actorId: null });
    expect(first.changed).toBeGreaterThanOrEqual(2);
    const notes = await notesOf(ids.analysed);
    expect(notes.map((n) => n.sourceRef)).toEqual(expect.arrayContaining([`promo:${ids.analysed}`, `promo-copy:${ids.analysed}`]));
    expect(notes).toHaveLength(first.changed);
    const review = notes.find((n) => n.sourceRef === `promo:${ids.analysed}`)!;
    expect(review.body).toContain(`- Publisher: Reteach House ${S}`);
    expect(review.body).toContain(`- Editor: Reteach Guru ${S}`);
    expect(review.body).toContain(`- Publications registry: publisher \`registry:publisher:${ids.publisher}\`, publication \`registry:publication:${ids.publication}\``);
    expect(review.body).toContain("- Analyzed: 2026-11-20");
    const copy = notes.find((n) => n.sourceRef === `promo-copy:${ids.analysed}`)!;
    expect(copy.body).toContain(`registry:publication:${ids.publication}`);

    const again = await reteachPromoNotes({ promoIds: [ids.analysed] });
    expect(again).toMatchObject({ changed: 0, unchanged: first.changed, kept: 0 });
    expect(await notesOf(ids.analysed)).toHaveLength(first.changed);
    // Each write is audited against the note.
    const audits = await tenantDb(ids.org).auditLog.count({ where: { action: "brain.promo_note_retaught", targetType: "knowledge_page" } });
    expect(audits).toBe(first.changed);
    expect(aiCalls).not.toHaveBeenCalled();
  });

  it("keeps a note staff edited when the links change", async () => {
    const t = tenantDb(ids.org);
    await t.knowledgePage.updateMany({ where: { sourceRef: `promo:${ids.analysed}` }, data: { body: "Staff wrote this.", updatedById: ids.user } });
    await platformTx((tx) => tx.promoGuru.deleteMany({ where: { promoId: ids.analysed } }));
    const r = await reteachPromoNotes({ promoIds: [ids.analysed] });
    expect(r.kept).toBe(1);
    expect((await t.knowledgePage.findFirst({ where: { sourceRef: `promo:${ids.analysed}` } }))?.body).toBe("Staff wrote this.");
    // The copy note (not edited) follows the new links: no guru any more.
    expect((await t.knowledgePage.findFirst({ where: { sourceRef: `promo-copy:${ids.analysed}` } }))?.body).not.toContain(`registry:guru:`);
  });

  it("re-teaches a promo after its registry links change", async () => {
    expect(await notesOf(ids.relink)).toHaveLength(0);
    const counts = await linkPromoRegistry(ids.relink);
    expect(counts.publicationsLinked).toBe(1);
    // The re-teach runs in the background (outside a request): wait for it.
    let review: { body: string } | null = null;
    for (let i = 0; i < 50 && !review?.body.includes("Publications registry:"); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      review = await tenantDb(ids.org).knowledgePage.findFirst({ where: { sourceRef: `promo:${ids.relink}` } });
    }
    expect(review?.body).toContain(`registry:publication:${ids.publication}`);
    expect(aiCalls).not.toHaveBeenCalled();
  });

  it("the job is registered with a dry run that writes nothing", async () => {
    const job = JOBS.find((j) => j.name === "promo-model.reteach-notes");
    expect(job?.acceptsDryRun).toBe(true);
    const before = await tenantDb(ids.org).knowledgePage.count();
    const lines: string[] = [];
    const result = (await job!.run({ scheduledFor: new Date(), trigger: "manual", dryRun: true, log: (line) => lines.push(line) })) as { dryRun: boolean; promos: number };
    expect(result.dryRun).toBe(true);
    expect(result.promos).toBeGreaterThanOrEqual(2);
    expect(lines.join(" ")).toContain("Dry run (nothing written)");
    expect(await tenantDb(ids.org).knowledgePage.count()).toBe(before);
    expect(aiCalls).not.toHaveBeenCalled();
  });
});
