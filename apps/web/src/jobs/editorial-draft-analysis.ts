import { defineJob } from "@/lib/jobs/types";
import { drainDraftAnalyses } from "@/features/promo-projects/drafts";

/**
 * Promo project drafts: run the draft analyses that are waiting (Analyze, or a stage marked "Analyze the newest
 * draft automatically"). Each is normally started right after the click or the stage move; this picks up any a
 * server restart left queued, and queues once more a run left "running" for over 30 minutes. Idempotent: a draft is
 * claimed (queued → running) before it is read, and never analyzed twice for one request.
 */
export const editorialDraftAnalysis = defineJob({
  name: "editorial.draft-analysis",
  description: "Promo projects: run the draft analyses that are waiting (Analyze or a stage that analyzes the newest draft), and retry ones a restart interrupted.",
  schedule: "*/5 * * * *",
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    const r = await drainDraftAnalyses({ limit: 6 });
    if (r.done || r.failed || r.requeued) ctx.log(`Analyzed ${r.done}, failed ${r.failed}, skipped ${r.skipped}, queued again ${r.requeued}.`);
    return r;
  },
});
