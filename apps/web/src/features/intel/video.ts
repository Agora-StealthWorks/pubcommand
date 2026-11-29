import { aiConfigured, runStructured } from "@pubcommand/ai";
import { brandProfile, brandPromptContext } from "@pubcommand/core";
import { appendOrgAudit, organizationHasModule, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import { logAiUsage } from "../ai/usage";
import { teachBrain } from "../brain/teach";
import { runPromoAnalysis } from "../promos/server";
import {
  CaptureError,
  EXTRACTION_SCHEMA,
  HEADLINE_SCHEMA,
  HEADLINE_SYSTEM,
  cleanHeadline,
  headlinePrompt,
  pageHeadline,
  videoPromoText,
  VIDEO_EXTRACTION_SYSTEM,
  checkUrlShape,
  contentLinks,
  emailBrainNote,
  extractLinks,
  guessLandingUrl,
  hostOf,
  isCommercial,
  isoDay,
  matchVideoCompetitor,
  normalizeExtraction,
  runCapturePipeline,
  videoExtractionPrompt,
  videoLimits,
  type EmailExtraction,
  type VideoStep,
} from "../../../../../modules/intel/index";
import type { IntelBrand } from "./context";
import { loadBrand } from "./gmail";
import { captureLanding, loadLanding, storeLandingHtml } from "./landing";
import { linkVideo } from "./registry";
import { matchPublisherForPage, organizationScope, senderPublisherMatcher } from "./video-publisher";
import { createWorkspace, ToolMissingError } from "./video-tools";

/** A RUNNING capture whose heartbeat stopped this long ago was interrupted (server restart). */
export const VIDEO_STALE_MS = 10 * 60_000;
const HEARTBEAT_MS = 60_000;
/** A whole capture is stopped after this long. */
const CAPTURE_TIMEOUT_MS = 40 * 60_000;
const MAX_ATTEMPTS = 2;

/** Videos are serialized: one capture at a time per server (they are CPU-, disk- and bandwidth-heavy). */
let capturing = false;

function bypass<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return fn(tx);
  });
}

/** Deleted or suspended organizations: their queued captures wait (and run again if restored). */
async function offOrganizationIds(tx: Prisma.TransactionClient): Promise<string[]> {
  const rows = await tx.organization.findMany({ where: { OR: [{ deletedAt: { not: null } }, { suspendedAt: { not: null } }] }, select: { id: true } });
  return rows.map((row) => row.id);
}

export function isVideoStale(status: string, updatedAt: Date): boolean {
  return status === "RUNNING" && Date.now() - updatedAt.getTime() > VIDEO_STALE_MS;
}

/** Queue a capture. Returns the new video id, or an error to show. */
export async function queueVideo(input: { organizationId: string; brandId: string; actorId: string; url: string }): Promise<{ id: string } | { error: string }> {
  const shape = checkUrlShape(input.url);
  if (!shape.ok) return { error: shape.reason };
  const url = shape.url.toString().slice(0, 2000);
  const db = tenantDb(input.organizationId);
  const recent = await db.intelVideo.findFirst({ where: { brandId: input.brandId, url, deletedAt: null, status: { in: ["QUEUED", "RUNNING"] } }, select: { id: true } });
  if (recent) return { id: recent.id };
  const row = await db.intelVideo.create({
    data: { organizationId: input.organizationId, brandId: input.brandId, url, platform: null, status: "QUEUED", createdById: input.actorId },
    select: { id: true },
  });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "intel.video.queued", targetType: "intel_video", targetId: row.id });
  return row;
}

/** Interrupted captures go back in the queue once, then fail. */
async function reapStaleVideos(): Promise<void> {
  const cutoff = new Date(Date.now() - VIDEO_STALE_MS);
  await bypass(async (tx) => {
    await tx.intelVideo.updateMany({ where: { status: "RUNNING", updatedAt: { lt: cutoff }, attempts: { lt: MAX_ATTEMPTS } }, data: { status: "QUEUED", step: null } });
    await tx.intelVideo.updateMany({
      where: { status: "RUNNING", updatedAt: { lt: cutoff }, attempts: { gte: MAX_ATTEMPTS } },
      data: { status: "FAILED", step: null, error: "The capture was interrupted twice (the server restarted). Try again.", finishedAt: new Date() },
    });
  });
}

/**
 * Work through the queue (oldest first, every organization) until it is empty
 * or the time budget runs out. One capture at a time, also across servers: a
 * fresh RUNNING row anywhere means another server is busy, so this one waits.
 */
export async function drainVideoQueue(options: { budgetMs?: number } = {}): Promise<{ processed: number; skipped?: string }> {
  if (capturing) return { processed: 0, skipped: "a capture is already running on this server" };
  capturing = true;
  const deadline = Date.now() + (options.budgetMs ?? 50 * 60_000);
  let processed = 0;
  try {
    await reapStaleVideos();
    while (Date.now() < deadline) {
      const { running, next } = await bypass(async (tx) => ({
        running: await tx.intelVideo.count({ where: { status: "RUNNING", deletedAt: null } }),
        next: await tx.intelVideo.findFirst({ where: { status: "QUEUED", deletedAt: null, organizationId: { notIn: await offOrganizationIds(tx) } }, orderBy: { createdAt: "asc" }, select: { id: true, organizationId: true, brandId: true } }),
      }));
      if (running > 0) return { processed, skipped: "another capture is running" };
      if (!next) break;
      const claimed = await tenantDb(next.organizationId).intelVideo.updateMany({
        where: { id: next.id, status: "QUEUED" },
        data: { status: "RUNNING", step: null, error: null, startedAt: new Date(), attempts: { increment: 1 } },
      });
      if (!claimed.count) continue;
      const brand = await loadBrand(next.organizationId, next.brandId);
      if (!brand) {
        await tenantDb(next.organizationId).intelVideo.updateMany({ where: { id: next.id }, data: { status: "FAILED", error: "The brand no longer exists." } });
        continue;
      }
      await captureVideo({ organizationId: next.organizationId, brand, videoId: next.id });
      processed += 1;
    }
    return { processed };
  } finally {
    capturing = false;
  }
}

/** Run one claimed capture end to end. Never throws. */
async function captureVideo(input: { organizationId: string; brand: IntelBrand; videoId: string }): Promise<void> {
  const db = tenantDb(input.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: input.videoId, brandId: input.brand.id } });
  if (!video) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CAPTURE_TIMEOUT_MS);
  let current: VideoStep | null = null;
  // Rewriting the step bumps updated_at, which tells other servers this capture is alive.
  const heartbeat = setInterval(() => {
    void db.intelVideo.updateMany({ where: { id: video.id, status: "RUNNING" }, data: { step: current } }).catch(() => undefined);
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  const setStep = async (step: VideoStep) => {
    current = step;
    await db.intelVideo.updateMany({ where: { id: video.id }, data: { step } });
  };
  let workspace: Awaited<ReturnType<typeof createWorkspace>> | null = null;
  try {
    const limits = videoLimits(process.env);
    workspace = await createWorkspace({ limits, onStep: setStep, signal: controller.signal });
    const result = await runCapturePipeline(workspace.deps, { url: video.url, limits });

    // The page the video sits on is its landing page; for platform links, the description's main link.
    let landingId: string | null = null;
    if (result.page) {
      landingId = (await storeLandingHtml({ organizationId: input.organizationId, brandId: input.brand.id, url: video.url, finalUrl: result.page.finalUrl, html: result.page.html }))?.id ?? null;
    } else if (result.description) {
      const guess = guessLandingUrl(contentLinks(extractLinks(null, result.description, 40)));
      if (guess) landingId = (await captureLanding({ organizationId: input.organizationId, brandId: input.brand.id, url: guess }).catch(() => null))?.id ?? null;
    }

    const competitors = await db.intelCompetitor.findMany({
      where: { brandId: input.brand.id, deletedAt: null },
      select: { id: true, name: true, products: true, websites: true, senderDomains: true },
    });
    const match = video.matchedBy === "manual" ? null : matchVideoCompetitor({ pageUrl: result.page?.finalUrl ?? video.url, uploader: result.uploader }, competitors);

    await db.intelVideoFrame.deleteMany({ where: { videoId: video.id } });
    for (const [position, frame] of result.frames.entries()) {
      await db.intelVideoFrame.create({ data: { organizationId: input.organizationId, videoId: video.id, position, atSec: frame.atSec, data: new Uint8Array(frame.data), size: frame.data.byteLength } });
    }
    // The publisher: the iSpy publisher whose domains the page is on, unless someone set it by hand.
    const publisher =
      video.publisherMatchedBy === "manual" ? null : await matchPublisherForPage(await organizationScope(input.organizationId), result.page?.finalUrl ?? video.url).catch(() => null);
    const headline = await readVideoHeadline({
      organizationId: input.organizationId,
      actorId: video.createdById,
      title: result.title,
      frames: result.frames,
      landingPageId: landingId,
    });
    const extract = aiConfigured() && (result.transcript.length > 0 || Boolean(landingId));
    await db.intelVideo.updateMany({
      where: { id: video.id },
      data: {
        status: "DONE",
        step: null,
        finishedAt: new Date(),
        mediaUrl: result.mediaUrl.slice(0, 2000),
        platform: result.platform,
        title: result.title,
        uploader: result.uploader,
        durationSec: result.durationSec,
        thumbnailUrl: result.thumbnailUrl,
        transcript: result.transcript.slice(0, 1_000_000),
        transcriptSource: result.transcriptSource,
        landingPageId: landingId,
        error: result.warnings.join(" ").slice(0, 1000) || null,
        ...(match ? { competitorId: match.competitorId, matchedBy: match.matchedBy } : {}),
        ...(publisher ? { ispyPublisherId: publisher.ispyPublisherId, publisherName: publisher.publisherName, publisherMatchedBy: publisher.publisherMatchedBy } : {}),
        headline: headline?.text ?? null,
        headlineSource: headline?.source ?? null,
        extractionStatus: extract ? "QUEUED" : "NONE",
        extractionError: aiConfigured() ? null : "The AI key is not set, so the video was not extracted. Add ANTHROPIC_API_KEY.",
      },
    });
    await appendOrgAudit(input.organizationId, { actorId: video.createdById, action: "intel.video.captured", targetType: "intel_video", targetId: video.id });
    if (extract) await runVideoExtraction({ organizationId: input.organizationId, brand: input.brand, videoId: video.id, actorId: video.createdById });
    await autoAnalyzePromo({ organizationId: input.organizationId, brand: input.brand, videoId: video.id, actorId: video.createdById, transcript: result.transcript });
  } catch (error) {
    const reason =
      error instanceof CaptureError || error instanceof ToolMissingError
        ? error.message
        : controller.signal.aborted
          ? "The capture took longer than 40 minutes and was stopped."
          : `The capture failed: ${error instanceof Error ? error.message : "unknown error"}`;
    await db.intelVideo.updateMany({ where: { id: video.id }, data: { status: "FAILED", step: null, error: reason.slice(0, 1000), finishedAt: new Date() } }).catch(() => undefined);
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    await workspace?.cleanup().catch(() => undefined);
  }
}

/** The same AI extraction emails get, read from the transcript and page. */
export async function runVideoExtraction(input: { organizationId: string; brand: IntelBrand; videoId: string; actorId: string | null }): Promise<void> {
  const db = tenantDb(input.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: input.videoId, brandId: input.brand.id, deletedAt: null }, include: { competitor: { select: { name: true } } } });
  if (!video) return;
  const publisherName = video.publisherName ?? video.competitor?.name ?? null;
  await db.intelVideo.updateMany({ where: { id: video.id }, data: { extractionStatus: "RUNNING", extractionError: null } });
  try {
    const landing = await loadLanding(input.organizationId, video.landingPageId);
    const page = landing?.status === "OK" ? landing : null;
    const links = contentLinks(page?.links ?? []).slice(0, 40);
    const answer = await runStructured<Parameters<typeof normalizeExtraction>[0]>({
      system: VIDEO_EXTRACTION_SYSTEM,
      input: [
        {
          type: "text",
          text: videoExtractionPrompt({
            brandContext: brandPromptContext(brandProfile(input.brand)),
            competitorName: publisherName,
            title: video.title,
            uploader: video.uploader,
            url: video.url,
            durationSec: video.durationSec,
            transcript: videoPromoText(video),
            links,
            landing: page,
          }),
        },
      ],
      schema: EXTRACTION_SCHEMA as unknown as Record<string, unknown>,
      effort: "low",
      maxTokens: 6000,
    });
    if (answer.status !== "ok") {
      if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: input.organizationId, moduleId: "intel", feature: "intel.video.extract", actorId: input.actorId, usage: answer.usage });
      await db.intelVideo.updateMany({ where: { id: video.id }, data: { extractionStatus: answer.status === "unavailable" ? "NONE" : "FAILED", extractionError: answer.reason } });
      return;
    }
    await logAiUsage({ organizationId: input.organizationId, moduleId: "intel", feature: "intel.video.extract", actorId: input.actorId, usage: answer.usage });
    const extraction = normalizeExtraction(answer.data, links, page?.finalUrl ?? null);
    await db.intelVideo.updateMany({
      where: { id: video.id },
      data: { extractionStatus: "DONE", extractionError: null, extraction: extraction as unknown as Prisma.InputJsonValue, extractionModel: answer.usage.model, extractedAt: new Date(), videoType: extraction.type },
    });
    await linkVideo(input.organizationId, input.brand.id, video.id).catch((error: unknown) => console.error("[intel] video registry link failed", error));
    if (isCommercial(extraction.type)) {
      const note = emailBrainNote({
        competitorName: publisherName,
        fromAddress: hostOf(video.url) ?? video.url,
        subject: `Video: ${video.title ?? video.url}`,
        receivedAt: video.createdAt,
        extraction,
      });
      await teachBrain({
        organizationId: input.organizationId,
        brandId: input.brand.id,
        sourceRef: `intel-video:${video.id}`,
        title: note.title,
        body: note.body.replace("Captured by Intel.", "Captured by Intel from a video transcript."),
        folder: "Competitor intel",
        source: "intel",
        actorId: input.actorId,
      });
    }
  } catch (error) {
    await db.intelVideo
      .updateMany({ where: { id: video.id }, data: { extractionStatus: "FAILED", extractionError: error instanceof Error ? error.message : "The extraction failed." } })
      .catch(() => undefined);
  }
}

/**
 * The transcript is the promo: when the organization has Promo Analyzer, every
 * capture with a usable transcript becomes a promo there and is analyzed at
 * once (no button needed). Never throws: a failure leaves the video as it is.
 */
async function autoAnalyzePromo(input: { organizationId: string; brand: IntelBrand; videoId: string; actorId: string | null; transcript: string }): Promise<void> {
  if (input.transcript.trim().length < 200) return;
  try {
    if (!(await organizationHasModule(input.organizationId, "promo-studio"))) return;
    const sent = await sendVideoToPromoAnalyzer({ organizationId: input.organizationId, brand: input.brand, videoId: input.videoId, actorId: input.actorId });
    if ("error" in sent) return;
    await sent.start();
  } catch (error) {
    console.error("[intel] automatic Promo Analyzer send failed", error);
  }
}

/** Create a Promo Analyzer promo from a video transcript and start its analysis. */
export async function sendVideoToPromoAnalyzer(input: { organizationId: string; brand: IntelBrand; videoId: string; actorId: string | null }): Promise<{ promoId: string; start: () => Promise<void> } | { error: string }> {
  const db = tenantDb(input.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: input.videoId, brandId: input.brand.id, deletedAt: null }, include: { competitor: { select: { name: true } } } });
  if (!video) return { error: "That video no longer exists." };
  if (video.analyzerPromoId) {
    const existing = await db.promo.findFirst({ where: { id: video.analyzerPromoId, deletedAt: null }, select: { id: true } });
    if (existing) return { promoId: existing.id, start: async () => undefined };
  }
  if (video.transcript.trim().length < 200) return { error: "This video has no usable transcript to analyze." };
  const extraction = video.extraction as EmailExtraction | null;
  const landing = await loadLanding(input.organizationId, video.landingPageId);
  const publisherName = video.publisherName ?? video.competitor?.name ?? null;
  const header = [
    `Video promo${publisherName ? ` from ${publisherName}` : ""}, captured ${isoDay(video.createdAt)}.`,
    video.assignedPublicationName ? `Publication: ${video.assignedPublicationCode ? `${video.assignedPublicationCode} (${video.assignedPublicationName})` : video.assignedPublicationName}${video.assignedBrandName ? `, ${video.assignedBrandName}` : ""}` : null,
    `Page: ${video.url}`,
    video.title ? `Title: ${video.title}` : null,
    landing?.status === "OK" && landing.headings.length ? `Headings on the page: ${landing.headings.slice(0, 3).join(" / ")}` : null,
    "",
    "Promo (headline and transcript):",
  ]
    .filter((line) => line !== null)
    .join("\n");
  const promo = await db.promo.create({
    data: {
      organizationId: input.organizationId,
      brandId: input.brand.id,
      title: `${publisherName ?? hostOf(video.url) ?? "Video"}: ${video.headline ?? video.title ?? "video transcript"}`.slice(0, 200),
      inputType: "text",
      sourceText: `${header}\n${videoPromoText(video)}`.slice(0, 400_000),
      publisher: publisherName,
      gurus: extraction?.experts ?? [],
      // The assigned publication's name: the publication's wiki lists promos by product.
      product: video.assignedPublicationCode ?? video.assignedPublicationName ?? extraction?.product ?? null,
      source: `intel-video:${video.id}`,
      analysisStatus: "QUEUED",
      uploadedById: input.actorId,
    },
    select: { id: true },
  });
  await db.intelVideo.updateMany({ where: { id: video.id }, data: { analyzerPromoId: promo.id } });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "promo.created", targetType: "promo", targetId: promo.id });
  return { promoId: promo.id, start: () => runPromoAnalysis({ organizationId: input.organizationId, promoId: promo.id, brand: input.brand, actorId: input.actorId }) };
}

/**
 * The promo's headline, the way VidRipper finds it: the AI reads the opening
 * screenshots (a VSL's headline card) and the page's headings; the page's own
 * text headline is the fallback without an AI key. Never throws.
 */
async function readVideoHeadline(input: {
  organizationId: string;
  actorId: string | null;
  title: string | null;
  frames: { atSec: number; data: Uint8Array }[];
  landingPageId: string | null;
}): Promise<{ text: string; source: "screenshot" | "page" } | null> {
  const landing = await loadLanding(input.organizationId, input.landingPageId).catch(() => null);
  const page = landing?.status === "OK" ? landing : null;
  const fallback = pageHeadline(page);
  const opening = input.frames.slice(0, 3);
  if (!aiConfigured() || !opening.length) return fallback ? { text: fallback, source: "page" } : null;
  try {
    const answer = await runStructured<{ headline: string | null; source: "screenshot" | "page" | "none" }>({
      system: HEADLINE_SYSTEM,
      input: [
        ...opening.map((frame) => ({ type: "image" as const, base64: Buffer.from(frame.data).toString("base64"), mediaType: "image/jpeg" as const })),
        { type: "text", text: headlinePrompt({ title: input.title, pageTitle: page?.title ?? null, pageHeadings: page?.headings ?? [], frameTimes: opening.map((frame) => frame.atSec) }) },
      ],
      schema: HEADLINE_SCHEMA as unknown as Record<string, unknown>,
      effort: "low",
      maxTokens: 600,
    });
    if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: input.organizationId, moduleId: "intel", feature: "intel.video.headline", actorId: input.actorId, usage: answer.usage });
    if (answer.status === "ok") {
      const text = cleanHeadline(answer.data.headline);
      if (text) return { text, source: answer.data.source === "page" ? "page" : "screenshot" };
      return fallback ? { text: fallback, source: "page" } : null;
    }
  } catch (error) {
    console.error("[intel] video headline failed", error);
  }
  return fallback ? { text: fallback, source: "page" } : null;
}

/**
 * Give videos and emails that were never matched (captured before publishers
 * came from iSpy, or while iSpy lacked the publisher) their iSpy publisher: a
 * video by its page's host, an email by its sender. Rows with no match are
 * marked "none" so they are not retried every run; Match publishers on the
 * inbox re-tries them. Hand-set publishers are never touched.
 */
export async function backfillPublishers(options: { limit?: number } = {}): Promise<{ videos: number; emails: number }> {
  const limit = options.limit ?? 2000;
  const [videos, emails] = await bypass(async (tx) => {
    const off = await offOrganizationIds(tx);
    return Promise.all([
      tx.intelVideo.findMany({ where: { deletedAt: null, publisherMatchedBy: null, status: "DONE", organizationId: { notIn: off } }, select: { id: true, organizationId: true, url: true }, take: limit }),
      tx.intelEmail.findMany({ where: { deletedAt: null, publisherMatchedBy: null, organizationId: { notIn: off } }, select: { id: true, organizationId: true, fromAddress: true }, take: limit }),
    ]);
  });
  const counts = { videos: 0, emails: 0 };
  for (const organizationId of new Set(videos.map((row) => row.organizationId))) {
    const scope = await organizationScope(organizationId);
    const db = tenantDb(organizationId);
    for (const row of videos.filter((video) => video.organizationId === organizationId)) {
      const match = await matchPublisherForPage(scope, row.url).catch(() => null);
      await db.intelVideo.updateMany({
        where: { id: row.id, publisherMatchedBy: null },
        data: match ? { ispyPublisherId: match.ispyPublisherId, publisherName: match.publisherName, publisherMatchedBy: match.publisherMatchedBy } : { publisherMatchedBy: "none" },
      });
      if (match) counts.videos += 1;
    }
  }
  for (const organizationId of new Set(emails.map((row) => row.organizationId))) {
    const publisherOf = await senderPublisherMatcher(organizationId);
    const db = tenantDb(organizationId);
    for (const row of emails.filter((email) => email.organizationId === organizationId)) {
      const match = publisherOf(row.fromAddress);
      await db.intelEmail.updateMany({
        where: { id: row.id, publisherMatchedBy: null },
        data: match ? { ispyPublisherId: match.ispyPublisherId, publisherName: match.publisherName, publisherMatchedBy: match.publisherMatchedBy } : { publisherMatchedBy: "none" },
      });
      if (match) counts.emails += 1;
    }
  }
  return counts;
}
