import { platformTx } from "@pubcommand/db";
import { RULE_GROUP_LABELS, RULES, type PromoRule, type RuleGroup } from "./rules";
import { loadTrackedPredictions } from "./run-brain";
import { firstPredictions, judgedPredictions, MIN_MEASURED, type TrackedBand, type TrackedPrediction } from "./tracking";

/**
 * Promos → Promo Model (org page /promo-studio/model): the model in plain words, the rules that held, and this
 * organization's own tracking. Read-only. Ranks and counts only: never revenue or orders.
 *
 * promo_predictions is a platform table (RLS platform_only), so the load goes through platformTx and is always
 * filtered to one organization's predictions (orgId). Only genuine pre-mail predictions are judged (tracking.ts).
 */

export type OrgBand = { band: TrackedBand; avgPullRank: number | null; n: number };

export type OrgModelSummary = {
  /** Promos scored before they mailed (first prediction per code), the only ones that judge the model. */
  preMail: number;
  /** Promos scored after they mailed: counted apart, never judged. */
  backtests: number;
  /** Promos (any context) whose frozen 30-day result is in. */
  withResults: number;
  /** Pre-mail predictions with a result, made before the first sale and not re-runs: the band averages use these. */
  judged: number;
  /** True once `judged` reaches MIN_MEASURED; below it the page says "Not enough yet". */
  enough: boolean;
  /** Average 30-day pull rank (0–1) of the judged predictions in each predicted band. */
  bands: OrgBand[];
};

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

/** Pure: the org page's numbers from one organization's tracked predictions. */
export function summarizeOrgModel(rows: readonly TrackedPrediction[]): OrgModelSummary {
  const preMail = firstPredictions(rows.filter((row) => row.preMail));
  const backtests = firstPredictions(rows.filter((row) => !row.preMail));
  const judged = judgedPredictions(rows);
  const bands = (["low", "middle", "high"] as const).map((band) => {
    const members = judged.filter((row) => row.band === band);
    return { band, avgPullRank: mean(members.map((row) => row.pullRank)), n: members.length };
  });
  return {
    preMail: preMail.length,
    backtests: backtests.length,
    withResults: firstPredictions(rows).filter((row) => row.pullRank !== null).length,
    judged: judged.length,
    enough: judged.length >= MIN_MEASURED,
    bands,
  };
}

/** This organization's tracking (never another organization's predictions). */
export async function loadOrgModel(orgId: string): Promise<OrgModelSummary> {
  const rows = await platformTx((tx) => loadTrackedPredictions(tx, { orgId }));
  return summarizeOrgModel(rows);
}

/** The rules that held, grouped as on the console's Rules page (plain-language titles only). */
export function heldRules(): { group: RuleGroup; label: string; rules: PromoRule[] }[] {
  const groups = Object.keys(RULE_GROUP_LABELS) as RuleGroup[];
  return groups
    .map((group) => ({ group, label: RULE_GROUP_LABELS[group], rules: RULES.filter((rule) => rule.group === group && rule.status === "held") }))
    .filter((entry) => entry.rules.length > 0);
}

export { MIN_MEASURED };
