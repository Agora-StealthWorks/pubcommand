import { runStructured } from "@pubcommand/ai";
import { brandProfile, brandPromptContext } from "@pubcommand/core";
import { tenantDb, type Prisma } from "@pubcommand/db";
import { addDays, fromDay, todayIn } from "../../../../../modules/editorial/dates";
import {
  normalizeWhatsWorking,
  WHATS_WORKING_SCHEMA,
  WHATS_WORKING_SYSTEM,
  whatsWorkingFacts,
  whatsWorkingPrompt,
  type WhatsWorkingAi,
  type WorkingSend,
} from "../../../../../modules/editorial/whats-working";
import { logAiUsage } from "../ai/usage";
import type { MarketKey } from "../reporting/view-options";
import { matchedRange } from "./send-stats";

export const WINDOW_DAYS = 30;
const STALE_MS = 10 * 60 * 1000;

export function isStale(status: string, updatedAt: Date): boolean {
  return (status === "QUEUED" || status === "RUNNING") && Date.now() - updatedAt.getTime() > STALE_MS;
}

/**
 * Compute the facts from Reporting's mailing sends matched to the brand's issues (send-stats.ts), store them, then ask
 * the AI to explain them. `market` is the person's Reporting market (reportingAccess()), checked by the action.
 * Without an AI key the facts still show; the page says why there is no write-up.
 */
export async function runWhatsWorking(input: {
  organizationId: string;
  brand: { id: string; name: string; niche?: string | null; audience?: string | null; complianceNotes?: string | null };
  insightId: string;
  actorId: string | null;
  market: MarketKey;
}): Promise<void> {
  const db = tenantDb(input.organizationId);
  try {
    await db.calendarInsight.updateMany({ where: { id: input.insightId }, data: { status: "RUNNING", error: null } });
    const today = todayIn();
    const range = await matchedRange({ organizationId: input.organizationId, brandId: input.brand.id, market: input.market, from: addDays(today, -WINDOW_DAYS), to: today });
    // One row per issue: the sum of its matched sends. The subject shown is its biggest send's.
    const sends: WorkingSend[] = range.issues.flatMap((issue) => {
      const stats = range.byIssue.get(issue.id);
      if (!stats || !stats.mailed || !issue.mailDate) return [];
      const biggest = range.sends.filter((s) => range.issueOf.get(s.id) === issue.id).sort((a, b) => b.mailed - a.mailed)[0];
      return [{
        issueId: issue.id,
        title: issue.title,
        pub: issue.publicationCode,
        day: issue.mailDate,
        issueType: issue.issueType,
        writer: issue.writer,
        subject: biggest?.subject ?? null,
        mailed: stats.mailed,
        opens: stats.opens,
        clicks: stats.clicks,
        revenue: stats.revenueCents / 100,
      }];
    });
    const facts = whatsWorkingFacts(sends, today, WINDOW_DAYS);
    await db.calendarInsight.updateMany({
      where: { id: input.insightId },
      data: { facts: facts as unknown as Prisma.InputJsonValue, issueCount: facts.sends, dataFrom: fromDay(facts.from), dataTo: fromDay(addDays(today, 0)) },
    });
    if (facts.sends === 0) {
      await db.calendarInsight.updateMany({ where: { id: input.insightId }, data: { status: "FAILED", error: `No sends from Reporting matched to your issues in the last ${WINDOW_DAYS} days.` } });
      return;
    }
    const answer = await runStructured<WhatsWorkingAi>({
      feature: "editorial.whats-working",
      system: WHATS_WORKING_SYSTEM,
      input: [{ type: "text", text: whatsWorkingPrompt(facts, brandPromptContext(brandProfile(input.brand))) }],
      schema: WHATS_WORKING_SCHEMA as unknown as Record<string, unknown>,
      effort: "medium",
      maxTokens: 8000,
    });
    if (answer.status !== "ok") {
      if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: input.organizationId, moduleId: "editorial", feature: "calendar.whats-working", actorId: input.actorId, usage: answer.usage });
      await db.calendarInsight.updateMany({ where: { id: input.insightId }, data: { status: "FAILED", error: answer.reason } });
      return;
    }
    await logAiUsage({ organizationId: input.organizationId, moduleId: "editorial", feature: "calendar.whats-working", actorId: input.actorId, usage: answer.usage });
    const content = normalizeWhatsWorking(answer.data, facts);
    await db.calendarInsight.updateMany({
      where: { id: input.insightId },
      data: { status: "DONE", error: null, model: answer.usage.model, content: content as unknown as Prisma.InputJsonValue },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The summary failed.";
    await db.calendarInsight.updateMany({ where: { id: input.insightId }, data: { status: "FAILED", error: reason } }).catch(() => undefined);
  }
}
