import { streamText, type AiInput } from "@pubcommand/ai";
import { brandProfile, brandPromptContext } from "@pubcommand/core";
import { tenantDb, type Prisma } from "@pubcommand/db";
import { logAiUsage, type AiChargeTo } from "../ai/usage";
import { currentAnalysisRow } from "./current";
import { teachBrain } from "../brain/teach";
import { getEditors, getPublications, publicationPromptBlock } from "../pubsetup/read";
import { brandScope, scopeWhere } from "../../../../../modules/knowledge/visibility";
import { promoTypeFromPrice, readability } from "../../../../../modules/promo-studio/analysis";
import { rankNotes } from "../../../../../modules/promo-studio/packager";
import { parseAnalysis } from "../../../../../modules/promo-studio/parse";
import { ANALYSIS_SYSTEM, analysisContext, analysisUserText, matchDirectory, type AnalysisContextInput } from "../../../../../modules/promo-studio/prompt";
import { analysisDigest, brainNoteV2, buildStored, intelNote, sourceCopyNote, type StoredAnalysisV2 } from "../../../../../modules/promo-studio/stored";
import { afterReview } from "../promo-model/pipeline";
import { loadPromoBrainMeta } from "../promo-model/registry-links";
import { mailDateLabel, mailDateOf } from "../promo-model/directory-core";
import { loadReportingMailDates, promoKeys } from "../promo-model/reporting-results";

/** Below this many characters of text, a PDF is treated as scanned and sent to the AI as a document. */
const SCANNED_PDF_TEXT_MIN = 800;
/** A run whose row has not moved this long (server restarted mid-run) is shown as interrupted. */
export const STALE_RUN_MS = 10 * 60 * 1000;
/** How often the streamed answer so far is written to the promo row for the live view. */
const LIVE_SAVE_MS = 1200;
const ANALYSIS_MAX_TOKENS = 32000;

export type ExtractedSource = {
  text: string;
  inputType: "docx" | "pdf" | "scanned-pdf" | "text";
  file?: { filename: string; mimeType: string; data: Buffer };
};

export async function extractSource(file: File | null, pasted: string): Promise<ExtractedSource | { error: string }> {
  if (file && file.size > 0) {
    const data = Buffer.from(await file.arrayBuffer());
    const name = file.name.toLowerCase();
    if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: data });
      if (!value.trim()) return { error: "That Word file has no text in it." };
      return { text: value.trim(), inputType: "docx", file: { filename: file.name, mimeType: file.type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data } };
    }
    if (name.endsWith(".pdf")) {
      const { extractText, getDocumentProxy } = await import("unpdf");
      let text = "";
      try {
        const pdf = await getDocumentProxy(new Uint8Array(data));
        const result = await extractText(pdf, { mergePages: true });
        text = (Array.isArray(result.text) ? result.text.join("\n") : result.text).trim();
      } catch {
        text = "";
      }
      const scanned = text.length < SCANNED_PDF_TEXT_MIN;
      return {
        text: scanned ? "" : text,
        inputType: scanned ? "scanned-pdf" : "pdf",
        file: { filename: file.name, mimeType: "application/pdf", data },
      };
    }
    if (name.endsWith(".txt") || name.endsWith(".md")) {
      return { text: data.toString("utf8").trim(), inputType: "text", file: { filename: file.name, mimeType: "text/plain", data } };
    }
    return { error: "Upload a .docx, .pdf or .txt file, or paste the copy." };
  }
  if (pasted.trim().length < 200) return { error: "Paste the full promo copy (at least a few paragraphs), or upload a file." };
  return { text: pasted.trim(), inputType: "text" };
}

type Brand = { id?: string; name: string; niche?: string | null; audience?: string | null; complianceNotes?: string | null };
type Db = ReturnType<typeof tenantDb>;
type PromoRow = NonNullable<Awaited<ReturnType<Db["promo"]["findFirst"]>>>;

/** "Mail date: 2025-05 (mailed again 2025-09)", "Planned mail date: …" or "Approx. mail date (no Reporting data): …", or null. */
async function promoMailLine(db: Db, promo: PromoRow): Promise<string | null> {
  // The same code set as the promo page: promo_codes creative and alias rows, plus promos.promo_code.
  const codes = await db.promoCode.findMany({ where: { promoId: promo.id, kind: { in: ["creative", "alias"] } }, select: { codeKey: true } });
  const keys = promoKeys({ promoCode: promo.promoCode, codes });
  const mail = await loadReportingMailDates(keys).catch(() => new Map<string, string[]>());
  const date = mailDateOf({ reportingMonths: keys.flatMap((k) => mail.get(k) ?? []), promoMonth: promo.mailMonth, runStartDate: promo.runStartDate });
  if (!date) return null;
  return `${mailDateLabel(date)}: ${date.value}${date.later?.length ? ` (mailed again ${date.later.join(", ")})` : ""}`;
}

/**
 * Everything the prompt's context block needs: the brand and its reader, Publication Setup and the Brain.
 * Promo Model v1 firewall (plan §7.2): no real-world results go in. No calibration examples, best performers
 * or results-derived lessons, and promo reviews and promo notes are left out of the Brain notes.
 */
async function gatherContext(db: Db, organizationId: string, promo: PromoRow, brand: Brand, visual: boolean): Promise<AnalysisContextInput> {
  const [publications, editors] = await Promise.all([getPublications(organizationId, promo.brandId, { activeOnly: true }), getEditors(organizationId, promo.brandId, { activeOnly: true })]);
  const directory: AnalysisContextInput["directory"] = {
    publications: publications.map((p) => ({ code: p.code, name: p.name, editors: p.editors.map((e) => e.name) })),
    editors: editors.map((e) => ({ name: e.name, title: e.title, publications: e.publications.map((p) => p.name) })),
  };
  const matches = matchDirectory(`${promo.title}\n${promo.sourceText}`, directory);
  const matchedEditors = new Set(matches.flatMap((m) => m.editors));
  const editorProfiles = editors
    .filter((e) => matchedEditors.has(e.name))
    .slice(0, 3)
    .map((e) => ({
      name: e.name,
      profile: [e.title, e.shortBio ?? e.longBio, e.credentials ? `Credentials: ${e.credentials}` : "", e.trackRecord ? `Track record: ${e.trackRecord}` : "", e.specialties.length ? `Specialties: ${e.specialties.join(", ")}` : ""]
        .filter(Boolean)
        .join("\n"),
    }));
  const matchedPub = matches.find((m) => m.kind === "publication")?.name ?? matches[0]?.publications[0] ?? promo.product;

  const [notes, publicationBlock] = await Promise.all([
    db.knowledgePage.findMany({
      where: { AND: [scopeWhere(brandScope(promo.brandId)), { NOT: { folder: "Promo reviews" } }, { NOT: { folder: { startsWith: "Promo model" } } }, { NOT: { sourceRef: { startsWith: "promo" } } }] },
      select: { title: true, body: true },
      orderBy: { updatedAt: "desc" },
      take: 80,
    }),
    matchedPub ? publicationPromptBlock(organizationId, promo.brandId, matchedPub).catch(() => "") : Promise.resolve(""),
  ]);
  const query = [promo.title, ...matches.map((m) => m.name), ...matches.flatMap((m) => m.publications)].join(" ");
  return {
    brandContext: brandPromptContext(brandProfile(brand)),
    directory,
    matches,
    publicationBlock,
    editorProfiles,
    brainNotes: rankNotes(notes, query, 3),
    visual,
    title: promo.title,
    // A date, not a result (the firewall holds): Reporting's Mail date for the code, else the planned or approximate one.
    mailDate: await promoMailLine(db, promo),
    promoCode: promo.promoCode,
  };
}

const running = new Set<string>();

/**
 * Run (or re-run) the analysis for one promo: one streamed answer in labelled
 * sections. It runs on the server, detached from any browser (after() or the
 * bulk queue), writing the answer so far to the promo row about once a second
 * so the page can show it live; closing the tab changes nothing. When it ends
 * the sections are parsed and saved as a new PromoAnalysis version, the Brain
 * is taught, the promo breakdown is written and the Promo Model scores the copy
 * (promo-model/pipeline.ts). The review itself no longer scores (no 1-10 number).
 */
export async function runPromoAnalysis(input: {
  organizationId: string;
  promoId: string;
  brand: Brand;
  actorId: string | null;
  /** The console analyzing another organization's promo: AI usage is logged on the console workspace (ai/usage.ts). */
  chargeTo?: AiChargeTo | null;
}): Promise<void> {
  const key = `${input.organizationId}:${input.promoId}`;
  if (running.has(key)) return;
  running.add(key);
  const db = tenantDb(input.organizationId);
  // The outcome lives on the promo row (status + error); the bulk queue reads it from there.
  const fail = async (reason: string) => {
    await db.promo.updateMany({ where: { id: input.promoId }, data: { analysisStatus: "FAILED", analysisError: reason.slice(0, 1000), analysisLive: null } }).catch(() => undefined);
  };
  try {
    const promo = await db.promo.findFirst({ where: { id: input.promoId, deletedAt: null } });
    if (!promo) return;
    await db.promo.updateMany({ where: { id: promo.id }, data: { analysisStatus: "RUNNING", analysisError: null, analysisLive: "", analysisStartedAt: new Date() } });

    // PDFs are read visually (layout, images); Word files and pasted copy are words only.
    const parts: AiInput[] = [];
    let visual = false;
    if (promo.inputType === "pdf" || promo.inputType === "scanned-pdf") {
      const source = await db.promoFile.findFirst({ where: { promoId: promo.id, kind: "source" } });
      if (source) {
        parts.push({ type: "pdf", base64: Buffer.from(source.data).toString("base64"), title: promo.title });
        visual = true;
      } else if (promo.inputType === "scanned-pdf") {
        return void (await fail("The original PDF is missing. Upload it again."));
      }
    }
    parts.push({ type: "text", text: analysisUserText({ text: promo.sourceText, visual }) });
    const context = await gatherContext(db, input.organizationId, promo, input.brand, visual);

    let lastSave = 0;
    let saving: Promise<unknown> = Promise.resolve();
    const answer = await streamText({
      feature: "promos.analyze",
      system: ANALYSIS_SYSTEM,
      context: analysisContext(context),
      input: parts,
      effort: "high",
      maxTokens: ANALYSIS_MAX_TOKENS,
      onText: async (text) => {
        const now = Date.now();
        if (now - lastSave < LIVE_SAVE_MS) return;
        lastSave = now;
        saving = db.promo.updateMany({ where: { id: promo.id }, data: { analysisLive: text } }).catch(() => undefined);
        await saving;
      },
    });
    await saving;
    if (answer.status === "unavailable") return void (await fail(answer.reason));
    await logAiUsage({ organizationId: input.organizationId, moduleId: "promo-studio", feature: "promo.analyze", actorId: input.actorId, chargeTo: input.chargeTo, usage: answer.status === "failed" ? (answer.usage ?? { model: "claude-opus-5-5", inputTokens: 0, outputTokens: 0 }) : answer.usage });
    if (answer.status === "failed") return void (await fail(answer.reason));

    const stored = buildStored({ raw: answer.text, finished: answer.status === "ok", visual, matches: context.matches });
    if (Object.keys(stored.sections).length === 0) {
      return void (await fail(answer.status === "truncated" ? `${answer.reason} Try again.` : "The AI answer was not in the expected format. Try again."));
    }
    const parsed = parseAnalysis(stored.sections);
    const digest = analysisDigest(stored, input.brand.name)!;
    // Promo Model v1: the review no longer produces a 1-10 score. Old analyses keep theirs.
    const score = null;
    const fk = promo.sourceText ? readability(promo.sourceText) : null;
    const version = (await db.promoAnalysis.count({ where: { promoId: promo.id } })) + 1;
    await db.promoAnalysis.create({
      data: {
        organizationId: input.organizationId,
        promoId: promo.id,
        version,
        model: answer.usage.model,
        result: stored as unknown as Prisma.InputJsonValue,
        score,
        inputTokens: answer.usage.inputTokens,
        outputTokens: answer.usage.outputTokens,
        createdById: input.actorId,
      },
    });
    // A run that stopped early is kept as an incomplete version, but never replaces a complete
    // review or its score: the page shows the earlier review with a notice and Re-analyze.
    if (answer.status === "truncated") {
      const current = await currentAnalysisRow(db, promo.id);
      if (current && current.version !== version) {
        await db.promo.updateMany({ where: { id: promo.id }, data: { analysisStatus: "DONE", analysisError: null, analysisLive: null } });
        return;
      }
    }
    const price = digest.detected.pricePoint;
    const detectedType = promoTypeFromPrice(price);
    await db.promo.updateMany({
      where: { id: promo.id },
      data: {
        analysisStatus: "DONE",
        analysisError: answer.status === "truncated" ? `${answer.reason} Sections it did not reach are marked; run it again for a full review.` : null,
        analysisLive: null,
        fkReadingEase: fk?.ease ?? null,
        fkGradeLevel: fk?.grade ?? null,
        // Detected details fill blanks only; anything a person typed wins. The detected publisher, product and gurus are
        // not written as text: they reach the registry links as hints (afterReview → linkPromoRegistry).
        promoType: promo.promoType || detectedType,
        pricePoint: promo.pricePoint ?? (price != null && Number.isFinite(price) ? price : null),
      },
    });
    // The detected type may move the promo into another results cohort.
    if (!promo.promoType && detectedType) await import("./insights").then((m) => m.retier(input.organizationId, promo.brandId)).catch(() => undefined);

    // The promo breakdown (unless staff edited it), the registry links from the detected details, and the blind
    // prediction in the background. Linking runs first so the Brain notes below name the linked records.
    await afterReview({ organizationId: input.organizationId, brandId: promo.brandId, promoId: promo.id, sections: stored.sections, actorId: input.actorId, chargeTo: input.chargeTo, detected: digest.detected }).catch(() => undefined);
    // Publisher, publication and gurus in the Brain notes come from the promo's registry links (names and registry ids);
    // the detected text is used only for a kind with no link.
    const detected = { publisher: digest.detected.publisher, gurus: digest.detected.gurus, product: digest.detected.product };
    const links = await loadPromoBrainMeta(promo.id, input.organizationId, detected).catch(() => ({ ...detected, registry: null }));
    const meta = { ...links, promoCode: promo.promoCode, analyzedAt: new Date() };
    await teachAnalysis({ organizationId: input.organizationId, brand: input.brand, promo, stored, fk, meta, intel: parsed.intel, score, actorId: input.actorId });
  } catch (error) {
    await fail(error instanceof Error ? error.message : "The analysis failed.");
  } finally {
    running.delete(key);
  }
}

/** Teach the brand's Brain: the review, the facts the promo states, and the promo's own copy. Soft-fails. */
async function teachAnalysis(input: {
  organizationId: string;
  brand: Brand;
  promo: PromoRow;
  stored: StoredAnalysisV2;
  fk: { ease: number; grade: number } | null;
  meta: { publisher?: string | null; gurus?: readonly string[]; product?: string | null; promoCode?: string | null; registry?: string | null; analyzedAt: Date };
  intel: ReturnType<typeof parseAnalysis>["intel"];
  score: number | null;
  actorId: string | null;
}): Promise<void> {
  const base = { organizationId: input.organizationId, brandId: input.promo.brandId, source: "promo-analyzer", actorId: input.actorId };
  const review = brainNoteV2({ title: input.promo.title, brandName: input.brand.name, stored: input.stored, fk: input.fk, meta: input.meta });
  await teachBrain({ ...base, sourceRef: `promo:${input.promo.id}`, title: review.title, body: review.body, folder: "Promo reviews" });
  const facts = intelNote({ title: input.promo.title, intel: input.intel, score: input.score, analyzedAt: input.meta.analyzedAt });
  if (facts) await teachBrain({ ...base, sourceRef: `promo-intel:${input.promo.id}`, title: facts.title, body: facts.body, folder: "Promo facts" });
  const copy = sourceCopyNote({
    title: input.promo.title,
    text: input.promo.sourceText,
    meta: [input.meta.publisher ? `Publisher: ${input.meta.publisher}` : "", input.meta.gurus?.length ? `Editor: ${input.meta.gurus.join(", ")}` : "", input.meta.promoCode ? `Promo code: ${input.meta.promoCode}` : "", input.meta.registry ? `Publications registry: ${input.meta.registry}` : "", input.score != null ? `Analyzer score: ${input.score.toFixed(1)}/10` : ""].filter(Boolean),
  });
  if (copy) await teachBrain({ ...base, sourceRef: `promo-copy:${input.promo.id}`, title: copy.title, body: copy.body, folder: "Promo copy" });
}

export function isStale(status: string, updatedAt: Date): boolean {
  return (status === "RUNNING" || status === "QUEUED") && Date.now() - updatedAt.getTime() > STALE_RUN_MS;
}
