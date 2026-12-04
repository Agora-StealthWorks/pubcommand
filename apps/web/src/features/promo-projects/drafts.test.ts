import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import type { ReadingResult } from "../promo-model/readers/run";

/**
 * Draft copy on promo projects against the local database: uploads are numbered and audited, removal is a soft
 * delete, an analysis is stored only on the draft (nothing in the Promo Model, promo_versions or the Brain), a stage
 * marked auto-analyze queues the newest draft once, and Go Live turns the promo live with the chosen draft in one
 * step (refused without a draft; leaving the launch stage keeps it live).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));
vi.mock("../main-brain/learn", () => ({ learnUp: async () => undefined }));
const runPromoAnalysis = vi.fn(async (_input: { promoId: string }) => undefined);
vi.mock("../promos/server", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), runPromoAnalysis: (input: { promoId: string }) => runPromoAnalysis(input) }));

const { loadProject } = await import("./data");
const { createProject, moveProjectStage } = await import("./records");
const { addDraft, drainDraftAnalyses, listDrafts, removeDraft, requestAnalysis, runDraftAnalysis, queueStageAnalysis } = await import("./drafts");
const { goLive } = await import("./go-live");
const { teachProject } = await import("./brain");
const { snapshotTarget } = await import("../usage/capture");
const { saveAiCall } = await import("../ai-models/telemetry");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", user: "", other: "" };
const scope = () => ({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, userId: ids.user });
const SECRET = `Unseen-draft-phrase-${suffix}`;
const copy = (n: number) => `${SECRET} draft ${n}. ` + "Dear reader, here is the opportunity of the decade and the one stock to own before it moves. ".repeat(12);

/** A fake reader: every reading answers with the given level (0-3 scales), so no AI is called. */
const reads: string[] = [];
const features: (string | undefined)[] = [];
const fakeReader = (lvl: number) => async (opts: { part: string; run: number; feature?: string }): Promise<ReadingResult> => {
  reads.push(opts.part);
  features.push(opts.feature);
  const answers: Record<string, number | string> = { new: lvl, one: lvl, hook: lvl, spec: lvl, event: lvl, emo: lvl, cred: lvl, big: lvl, topic: lvl, gut: lvl * 3, type: "secret", fmt: "letter" };
  return { status: "ok", answers, usage: { model: "fake", inputTokens: 1, outputTokens: 1 }, rubricVersion: "fake", readerModel: "fake", run: opts.run, copyHash: "x", inputNotes: {} };
};

async function stage(name: string) {
  return db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: null, name } });
}

async function newProject(title: string) {
  const made = await createProject(scope(), { title, publicationId: null, guruIds: [], format: null, targetedDate: null, launchDate: "2027-06-01", launchEstimated: false, notes: null, hotlistPageUrl: null, promoFileUrl: null, stageId: (await stage("Writing")).id, copywriterIds: [] });
  if (!made.ok) throw new Error(made.error);
  return made;
}

const load = async (id: string) => (await loadProject(ids.org, id))!;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.plan = (await db.plan.create({ data: { key: `pdr-${suffix}`, name: "Drafts test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `PDR ${suffix}`, slug: `pdr-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Drafts brand", slug: `pdr-b-${suffix}` } })).id;
  ids.user = (await db.user.create({ data: { email: `pdr-${suffix}@example.com`, name: "Jenna Writer" } })).id;
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("promo project drafts", () => {
  let projectId = "";
  let promoId = "";
  let first = "";
  let second = "";

  it("numbers uploads Draft 1, 2…, keeps the file, and audits each one", async () => {
    const made = await newProject("Grid squeeze");
    projectId = made.id;
    promoId = made.promoId;
    const loaded = await load(projectId);
    const a = await addDraft(scope(), loaded, { text: copy(1), source: "docx", note: null, file: { filename: "grid-v1.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: new Uint8Array([1, 2, 3]) } }, "Jenna");
    const b = await addDraft(scope(), loaded, { text: copy(2), source: "pasted", note: "New lead", file: null }, "Jenna");
    if (!a.ok || !b.ok) throw new Error("upload failed");
    first = a.id;
    second = b.id;
    expect([a.label, b.label]).toEqual(["Draft 1", "Draft 2"]);
    const rows = await listDrafts(ids.org, projectId);
    expect(rows.map((r) => [r.label, r.hasFile, r.note])).toEqual([["Draft 2", false, "New lead"], ["Draft 1", true, null]]);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "promo_draft.created", targetType: "promo_draft", targetId: { in: [first, second] } } })).toBe(2);
    expect(await db.promoProjectActivity.count({ where: { projectId, kind: "draft_added" } })).toBe(2);
    expect((await addDraft(scope(), loaded, { text: "too short", source: "pasted", note: null, file: null }, "Jenna")).ok).toBe(false);
  });

  it("stores an analysis only on the draft, with the change since the previous draft", async () => {
    expect(await requestAnalysis(scope(), projectId, first, "manual")).toMatchObject({ ok: true, queued: true });
    // Asking again while it waits does not queue a second run.
    expect(await requestAnalysis(scope(), projectId, first, "manual")).toMatchObject({ ok: true, queued: false });
    expect(await runDraftAnalysis(ids.org, first, { reader: fakeReader(1) })).toBe("done");
    expect(await runDraftAnalysis(ids.org, first, { reader: fakeReader(1) })).toBe("skipped");
    await requestAnalysis(scope(), projectId, second, "manual");
    expect(await runDraftAnalysis(ids.org, second, { reader: fakeReader(3) })).toBe("done");
    const [d2, d1] = await listDrafts(ids.org, projectId);
    expect(d1!.analysis!.score).toBeGreaterThanOrEqual(0);
    expect(d2!.analysis!.score).toBeLessThanOrEqual(100);
    expect(d2!.analysis!.groups.map((g) => g.label)).toEqual(["Big idea", "Lead", "Proof", "Close", "Flow"]);
    expect(d2!.change).not.toBeNull();
    expect(d2!.change!.score).toBe(d2!.analysis!.score - d1!.analysis!.score);
    expect(d1!.change).toBeNull();
    expect(reads.filter((p) => p === "r1")).toHaveLength(4);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "promo_draft.analyzed", targetId: { in: [first, second] } } })).toBe(2);
    // The readings ran under the no-copy feature.
    expect(new Set(features)).toEqual(new Set(["promo-drafts.reader"]));
    // The history and the audit log say a draft was analyzed, never its score.
    const notes = await db.promoProjectActivity.findMany({ where: { projectId, kind: "draft_analyzed" } });
    expect(notes.map((n) => n.note).sort()).toEqual(["Draft 1 was analyzed", "Draft 2 was analyzed"]);
    expect(notes.map((n) => n.toValue).sort()).toEqual(["Draft 1", "Draft 2"]);
    const audits = await db.auditLog.findMany({ where: { organizationId: ids.org, targetId: { in: [first, second] } } });
    for (const a of audits) expect(JSON.stringify(a.metadata)).not.toMatch(/score|band/);
    // Nothing reached the Promo Model.
    expect(await platformTx((tx) => tx.promoReading.count({ where: { orgId: ids.org } }))).toBe(0);
    expect(await platformTx((tx) => tx.promoPrediction.count({ where: { promoId } }))).toBe(0);
  });

  it("usage capture never copies a draft, its file or its analysis", async () => {
    expect(await snapshotTarget("promo_draft", first)).toEqual({ title: null, content: null });
    const file = await db.promoDraftFile.findFirstOrThrow({ where: { draftId: first } });
    expect(await snapshotTarget("promo_draft_file", file.id)).toEqual({ title: null, content: null });
  });

  it("keeps the last score while Analyze again runs and after it fails", async () => {
    const before = (await listDrafts(ids.org, projectId)).find((d) => d.id === first)!.analysis!.score;
    expect(await requestAnalysis(scope(), projectId, first, "manual")).toMatchObject({ ok: true, queued: true });
    expect((await listDrafts(ids.org, projectId)).find((d) => d.id === first)).toMatchObject({ analysisStatus: "queued", analysis: { score: before } });
    const failing = async (opts: { run: number }): Promise<ReadingResult> => ({ status: "failed", reason: "reader down", rubricVersion: "fake", run: opts.run });
    expect(await runDraftAnalysis(ids.org, first, { reader: failing })).toBe("failed");
    expect((await listDrafts(ids.org, projectId)).find((d) => d.id === first)).toMatchObject({ analysisStatus: "failed", analysis: { score: before } });
    await db.promoDraft.update({ where: { id: first }, data: { analysisStatus: "done", analysisError: null } });
  });

  it("the AI calls log keeps no copy of a draft reading", async () => {
    const callId = await saveAiCall({
      feature: "promo-drafts.reader",
      kind: "structured",
      provider: "anthropic",
      lane: "background",
      requestedModel: "m",
      model: "m",
      overridden: false,
      status: "ok",
      latencyMs: 1,
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      costUsd: null,
      request: { kind: "structured", system: "s", input: [{ type: "text", text: copy(1) }], schema: {} },
      output: SECRET,
      testRun: false,
    });
    const row = await platformTx((tx) => tx.aiCall.findUniqueOrThrow({ where: { id: callId } }));
    expect(row).toMatchObject({ request: null, output: null, preview: null, replayable: false });
    await platformTx((tx) => tx.aiCall.deleteMany({ where: { id: callId } }));
  });

  it("removes a draft softly, audited", async () => {
    const loaded = await load(projectId);
    const extra = await addDraft(scope(), loaded, { text: copy(3), source: "pasted", note: null, file: null }, "Jenna");
    if (!extra.ok) throw new Error(extra.error);
    expect(await removeDraft(scope(), loaded, extra.id, "Jenna")).toMatchObject({ ok: true, label: "Draft 3" });
    expect((await db.promoDraft.findUniqueOrThrow({ where: { id: extra.id } })).deletedAt).not.toBeNull();
    expect((await listDrafts(ids.org, projectId)).map((d) => d.label)).toEqual(["Draft 2", "Draft 1"]);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "promo_draft.deleted", targetId: extra.id } })).toBe(1);
    // The next upload is Draft 4: numbers are never reused.
    const next = await addDraft(scope(), loaded, { text: copy(4), source: "pasted", note: null, file: null }, "Jenna");
    expect(next).toMatchObject({ ok: true, label: "Draft 4" });
    if (next.ok) await removeDraft(scope(), loaded, next.id, "Jenna");
  });

  it("a stage marked auto-analyze queues the newest draft once, without blocking the move", async () => {
    const loaded = await load(projectId);
    const extra = await addDraft(scope(), loaded, { text: copy(5), source: "pasted", note: null, file: null }, "Jenna");
    if (!extra.ok) throw new Error(extra.error);
    const legal = await stage("Legal");
    await db.promoProjectStage.update({ where: { id: legal.id }, data: { autoAnalyze: true } });
    pending.length = 0;
    const moved = await moveProjectStage(scope(), await load(projectId), legal.id, { draftsVisible: true, who: "Jenna" });
    expect(moved).toMatchObject({ ok: true, analyzing: true });
    expect((await db.promoDraft.findUniqueOrThrow({ where: { id: extra.id } })).analysisStatus).toBe("queued");
    // Moving away and back (or a second request) queues nothing more.
    expect(await queueStageAnalysis(scope(), projectId)).toBeNull();
    const out = await drainDraftAnalyses({ reader: fakeReader(2) });
    expect(out.done).toBeGreaterThanOrEqual(1);
    expect((await db.promoDraft.findUniqueOrThrow({ where: { id: extra.id } })).analysisStatus).toBe("done");
    expect(await queueStageAnalysis(scope(), projectId)).toBeNull();
    await removeDraft(scope(), await load(projectId), extra.id, "Jenna");
  });

  it("before Go Live no draft text is in promo_versions, the promo, the Brain or the Promo Model", async () => {
    expect(await db.promoVersion.count({ where: { promoId } })).toBe(0);
    // draft-promos: the test reads its own draft promo.
    const promo = await db.promo.findUniqueOrThrow({ where: { id: promoId } });
    expect(promo).toMatchObject({ lifecycle: "draft", sourceText: "", visibilitySource: "draft" });
    expect(await db.knowledgePage.count({ where: { organizationId: ids.org, body: { contains: SECRET } } })).toBe(0);
    expect(await teachProject({ organizationId: ids.org, projectId, actorId: ids.user })).toBe("retired");
    expect(await platformTx((tx) => tx.promoReading.count({ where: { orgId: ids.org } }))).toBe(0);
  });

  it("refuses the launch stage without a draft, or for someone who may not read the drafts", async () => {
    const empty = await newProject("Empty project");
    const complete = await stage("Complete");
    expect(await moveProjectStage(scope(), await load(empty.id), complete.id, { draftsVisible: true })).toMatchObject({ ok: false, error: expect.stringMatching(/Upload a draft first/) });
    expect(await goLive(scope(), await load(empty.id), { draftId: null, moveToLaunch: true, who: "Jenna", draftsVisible: true })).toMatchObject({ ok: false, error: expect.stringMatching(/Upload a draft first/) });
    // Someone who may not read the drafts never launches: not by the stage, not by Go Live.
    expect(await moveProjectStage(scope(), await load(projectId), complete.id, { draftsVisible: false })).toMatchObject({ ok: false, error: expect.stringMatching(/Only the project's owner/) });
    expect(await goLive(scope(), await load(projectId), { draftId: null, moveToLaunch: true, who: "Teammate", draftsVisible: false })).toMatchObject({ ok: false, error: expect.stringMatching(/Only the project's owner/) });
    // They may still move it between the other stages.
    const back = await moveProjectStage(scope(), await load(projectId), (await stage("Writing")).id, { draftsVisible: false });
    expect(back).toMatchObject({ ok: true });
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: promoId } })).lifecycle).toBe("draft");
    // A new project never starts in the launch stage.
    const made = await createProject(scope(), { title: "Straight to launch", publicationId: null, guruIds: [], format: null, targetedDate: null, launchDate: null, launchEstimated: false, notes: null, hotlistPageUrl: null, promoFileUrl: null, stageId: complete.id, copywriterIds: [] });
    expect(made).toMatchObject({ ok: false });
  });

  it("Go Live makes the chosen draft the promo's live copy in one step, audited, and the Brain learns it", async () => {
    pending.length = 0;
    const result = await goLive(scope(), await load(projectId), { draftId: first, moveToLaunch: true, who: "Jenna", draftsVisible: true });
    if (!result.ok) throw new Error(result.error);
    expect(result).toMatchObject({ label: "Draft 1", movedTo: "Complete" });
    // draft-promos: the test reads its own promo after Go Live.
    const promo = await db.promo.findUniqueOrThrow({ where: { id: promoId } });
    expect(promo).toMatchObject({ lifecycle: "live", visibility: null, visibilitySource: "default", inputType: "docx", filename: "grid-v1.docx", currentVersionId: result.versionId });
    expect(promo.sourceText).toContain(`${SECRET} draft 1`);
    const version = await db.promoVersion.findUniqueOrThrow({ where: { id: result.versionId } });
    expect(version).toMatchObject({ status: "live", isPrimary: true, source: "docx", label: "Primary copy", promoId });
    expect(version.copyHash).toMatch(/^[0-9a-f]{64}$/);
    // The uploaded file became the promo's source file, byte for byte.
    const source = await db.promoFile.findFirstOrThrow({ where: { promoId, kind: "source" } });
    expect(source).toMatchObject({ filename: "grid-v1.docx", size: 3, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    expect([...source.data]).toEqual([1, 2, 3]);
    // The Promo Analyzer analyzes the live promo, as it does an upload.
    expect(promo.analysisStatus).toBe("QUEUED");
    const project = await db.promoProject.findUniqueOrThrow({ where: { id: projectId } });
    expect(project).toMatchObject({ liveDraftId: first, launchedById: ids.user });
    expect(project.launchedAt).not.toBeNull();
    expect(project.copyOpenedAt).not.toBeNull();
    expect(project.stageId).toBe((await stage("Complete")).id);
    for (const action of ["promo.went_live", "promo_version.created", "promo_draft.published", "promo_project.launched"]) {
      expect(await db.auditLog.count({ where: { organizationId: ids.org, action } }), action).toBe(1);
    }
    // The launch event stays on the calendar.
    expect(project.launchEventId).not.toBeNull();
    expect((await db.calendarEvent.findUniqueOrThrow({ where: { id: project.launchEventId! } })).deletedAt).toBeNull();
    // The Brain learns the promo now (planning facts, never the other drafts).
    runPromoAnalysis.mockClear();
    for (const fn of pending.splice(0)) await fn();
    expect(runPromoAnalysis).toHaveBeenCalledWith(expect.objectContaining({ promoId }));
    const note = await db.knowledgePage.findFirst({ where: { organizationId: ids.org, sourceRef: `promo-project:${projectId}`, deletedAt: null } });
    expect(note?.title).toBe("Promo: Grid squeeze");
    expect(await db.knowledgePage.count({ where: { organizationId: ids.org, body: { contains: `${SECRET} draft 2` } } })).toBe(0);
    // The live draft cannot be removed; a second Go Live is refused.
    expect(await removeDraft(scope(), await load(projectId), first, "Jenna")).toMatchObject({ ok: false });
    expect(await goLive(scope(), await load(projectId), { draftId: second, moveToLaunch: true, who: "Jenna", draftsVisible: true })).toMatchObject({ ok: false, error: "This promo is already live." });
  });

  it("moving back out of the launch stage keeps the promo live and says so", async () => {
    const moved = await moveProjectStage(scope(), await load(projectId), (await stage("Production")).id, { draftsVisible: true });
    expect(moved).toMatchObject({ ok: true, stillLive: true });
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: promoId } })).lifecycle).toBe("live");
    expect(await db.promoProjectActivity.count({ where: { projectId, kind: "stage_changed", note: "the promo stays live" } })).toBe(1);
  });

  it("reaching the launch stage goes live with the newest draft", async () => {
    const made = await newProject("Stage launch");
    const loaded = await load(made.id);
    await addDraft(scope(), loaded, { text: copy(7), source: "pasted", note: null, file: null }, "Jenna");
    const newest = await addDraft(scope(), loaded, { text: copy(8), source: "pasted", note: null, file: null }, "Jenna");
    const moved = await moveProjectStage(scope(), await load(made.id), (await stage("Complete")).id, { draftsVisible: true, who: "Jenna" });
    expect(moved).toMatchObject({ ok: true, wentLive: "Draft 2" });
    expect((await db.promoProject.findUniqueOrThrow({ where: { id: made.id } })).liveDraftId).toBe(newest.ok ? newest.id : "");
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: made.promoId } })).lifecycle).toBe("live");
  });

  it("two Go Lives at once: one version, the second is refused", async () => {
    const made = await newProject("Race launch");
    await addDraft(scope(), await load(made.id), { text: copy(9), source: "pasted", note: null, file: null }, "Jenna");
    const loaded = await load(made.id);
    const results = await Promise.all([1, 2].map(() => goLive(scope(), loaded, { draftId: null, moveToLaunch: true, who: "Jenna", draftsVisible: true })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, error: "This promo is already live." });
    expect(await db.promoVersion.count({ where: { promoId: made.promoId } })).toBe(1);
  });

  it("Go Live keeps a move someone made meanwhile", async () => {
    const made = await newProject("Moved meanwhile");
    await addDraft(scope(), await load(made.id), { text: copy(10), source: "pasted", note: null, file: null }, "Jenna");
    const stale = await load(made.id);
    expect(await moveProjectStage(scope(), stale, (await stage("Legal")).id, { draftsVisible: true })).toMatchObject({ ok: true });
    expect(await goLive(scope(), stale, { draftId: null, moveToLaunch: true, who: "Jenna", draftsVisible: true })).toMatchObject({ ok: false, error: expect.stringMatching(/Someone just moved/) });
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: made.promoId } })).lifecycle).toBe("draft");
  });

  it("a draft removed while Go Live runs is not published: everything rolls back", async () => {
    const made = await newProject("Removed meanwhile");
    const added = await addDraft(scope(), await load(made.id), { text: copy(11), source: "pasted", note: null, file: null }, "Jenna");
    if (!added.ok) throw new Error(added.error);
    const loaded = await load(made.id);
    let removed!: () => void;
    const removedNow = new Promise<void>((r) => (removed = r));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    // Someone removes the draft in a transaction that has not committed yet when Go Live reads it.
    const remover = db.$transaction(async (tx) => {
      await tx.promoDraft.update({ where: { id: added.id }, data: { deletedAt: new Date() } });
      removed();
      await gate;
    });
    await removedNow;
    const live = goLive(scope(), loaded, { draftId: added.id, moveToLaunch: true, who: "Jenna", draftsVisible: true });
    await new Promise((r) => setTimeout(r, 400));
    release();
    await remover;
    expect(await live).toMatchObject({ ok: false, error: expect.stringMatching(/was just removed|no longer exists/) });
    expect(await db.promoVersion.count({ where: { promoId: made.promoId } })).toBe(0);
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: made.promoId } })).lifecycle).toBe("draft");
  });
});
