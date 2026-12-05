"use server";

import { runStructured } from "@pubcommand/ai";
import { logAiUsage } from "../ai/usage";
import { aggregatorContext } from "./context";
import {
  FALLBACK_QUESTIONS,
  normalizePlan,
  normalizeQuestions,
  PLAN_SCHEMA,
  PLAN_SYSTEM,
  planPrompt,
  QUESTIONS_SCHEMA,
  QUESTIONS_SYSTEM,
  questionsPrompt,
  type FeedPlan,
  type WizardAnswer,
  type WizardQuestion,
} from "../../../../../modules/aggregator/prompts";

/**
 * The new-feed wizard's two AI steps, called from the wizard page. Both work without the AI: the questions fall back
 * to a fixed set and the plan to the topic itself, so a feed can always be made.
 */
export async function askFeedQuestions(topic: string): Promise<{ ok: true; name: string; questions: WizardQuestion[]; note?: string } | { ok: false; error: string }> {
  const context = await aggregatorContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!context.viewer.canWrite) return { ok: false, error: "You need aggregator.write to make a feed." };
  const text = String(topic ?? "").trim().slice(0, 1500);
  if (text.length < 4) return { ok: false, error: "Say what you are looking for in a few words." };
  const answer = await runStructured<unknown>({ feature: "aggregator.questions", system: QUESTIONS_SYSTEM, input: [{ type: "text", text: questionsPrompt(text) }], schema: QUESTIONS_SCHEMA, effort: "low", maxTokens: 3000 });
  if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: context.viewer.organizationId, moduleId: "aggregator", feature: "aggregator.questions", actorId: context.viewer.actorId, usage: answer.usage });
  if (answer.status !== "ok") return { ok: true, name: text.slice(0, 60), questions: FALLBACK_QUESTIONS, note: "The AI could not suggest questions just now, so here are the standard ones." };
  const result = normalizeQuestions(answer.data);
  return { ok: true, name: result.name || text.slice(0, 60), questions: result.questions };
}

export async function buildFeedPlan(topic: string, answers: WizardAnswer[]): Promise<{ ok: true; plan: FeedPlan; note?: string } | { ok: false; error: string }> {
  const context = await aggregatorContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!context.viewer.canWrite) return { ok: false, error: "You need aggregator.write to make a feed." };
  const text = String(topic ?? "").trim().slice(0, 1500);
  const clean = (Array.isArray(answers) ? answers : []).slice(0, 8).map((row) => ({ question: String(row?.question ?? "").slice(0, 200), answer: String(row?.answer ?? "").slice(0, 500) }));
  const answer = await runStructured<unknown>({ feature: "aggregator.plan", system: PLAN_SYSTEM, input: [{ type: "text", text: planPrompt(text, clean) }], schema: PLAN_SCHEMA, effort: "medium", maxTokens: 4000 });
  if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: context.viewer.organizationId, moduleId: "aggregator", feature: "aggregator.plan", actorId: context.viewer.actorId, usage: answer.usage });
  if (answer.status !== "ok") return { ok: true, plan: normalizePlan({}, text), note: "The AI could not build a plan just now. The feed will search for your topic as written; you can run it again later." };
  return { ok: true, plan: normalizePlan(answer.data, text) };
}
