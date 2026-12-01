/**
 * Promo Model v1: the Master Brain notes (folder "Promo model"), as pure builders. run-brain.ts writes them.
 *
 * - Model card: what the model is, what it predicts, the tested numbers with their caveats, the production version,
 *   the limits.
 * - One note per rule (rules.ts) with status and evidence.
 * - Corrections of record.
 * - The monthly tracking report (tracking.ts).
 *
 * Ranks and correlations only: never revenue or order figures (assertNoMoney). These notes explain the model to
 * staff and BrainChat; they are never given to a reader or judge (readers/firewall.ts).
 */
import { formatR, RULE_GROUP_LABELS, RULE_SCOPE_LABELS, RULE_STATUS_LABELS, RULES, type PromoRule, type RuleHistoryPoint, type RuleStatus } from "./rules";
import { formatCorrelation, VERDICT_LABELS, type Correlation, type RuleEvidence, type TrackingReport } from "./tracking";

export const PROMO_MODEL_FOLDER = "Promo model";
export const PROMO_MODEL_SOURCE = "promo-model";
export const MODEL_CARD_KEY = "promo-model:model-card";
export const CORRECTIONS_KEY = "promo-model:corrections";
export const ruleKey = (id: string) => `promo-model:rule:${id}`;
export const trackingKey = (month: string) => `promo-model:tracking:${month}`;

export type BrainNoteDraft = { key: string; title: string; body: string; meta?: Record<string, unknown> };

export type ProductionVersion = { id: string; trainedThrough: Date | null; promotedAt: Date | null } | null;

const FIREWALL_LINE = "Firewall: nothing in this folder is ever sent to a promo reader or judge. It explains the model to staff; it never feeds a score.";

/** Throws if a note would carry a dollar figure: the Brain gets ranks and correlations only. */
export function assertNoMoney(body: string): void {
  if (/\$\s?\d|\bUSD\s?\d|\d\s?(?:k|m|mm)?\s?(?:dollars|revenue)\b/i.test(body)) throw new Error("Promo model notes must not contain revenue figures.");
}

const monthName = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "—");

function headline(report: TrackingReport | null): string {
  if (!report) return "No tracking report yet.";
  const r = report.rolling.all;
  return r.status === "ok" ? `Rolling correlation over the latest ${r.n} measured promos: ${formatCorrelation(r)}.` : `Not enough yet: ${r.n} of 30 promos scored before mailing have 30-day results.`;
}

export function modelCardNote(production: ProductionVersion, report: TrackingReport | null): BrainNoteDraft {
  const version = production
    ? `Production version: **${production.id}** (trained through ${day(production.trainedThrough)}, promoted ${day(production.promotedAt)}).`
    : "Production version: none promoted yet. The tested design below is v1.";
  const body = [
    "# Promo model: model card",
    "",
    "## What it is",
    "A blind, code-computed prediction of how a long-form promo (sales letter or video script) will sell, made from the copy before it mails. AI readers answer fixed questions about the copy and never see results, codes or sales. Code turns their answers into a score and combines it with the product's past average and a head-to-head ranking against that product's earlier promos.",
    "",
    "## What it predicts",
    "**Same-list pull**: how a promo sold compared with other promos sent to the same lists, over each list's first 30 days. Front-end promos are judged on orders, back-end promos on sales. The result is a rank between 0 and 1 within front-end or back-end (`pull_rank`), shown as a Low, Middle or High band and a percentile.",
    "",
    "## Tested numbers (and how much to trust them)",
    "- **+0.62** Spearman correlation with pull rank on promos the model never saw (158 promos, five cut dates; front-end +0.56, back-end +0.44).",
    "- Product average alone: +0.48. Copy alone: +0.57 in the test, but about **40 variants were tried** on the same 158 promos, so treat copy alone as **+0.50 to +0.55**.",
    "- **The ceiling is about 0.85**: scoring the same promos twice on two halves of their lists agrees at 0.85 (front-end) and 0.87 (back-end). No predictor can do better than that.",
    "- Within the same product the head-to-head ranking correlates about +0.32 with results: a guide to which variant to test first, not a replacement for the split test.",
    "- These are backtests. The real proof is promos scored before mailing and measured 30 days later: see the monthly tracking notes.",
    "",
    "## Versions",
    "- **v1** is the design tested above. Every prediction made with it keeps the label v1 and stays frozen.",
    "- **v1.2** (new scoring from December 2026) is v1 refitted the same way without 16 counted traits that measure how a transcript was typed, not what it says (capitals, bullets, ellipses, subheads, parentheses, exclamations, commas, sentence and paragraph lengths, transitions, questions). Promos are mostly videos read as transcripts. Same five-period test: +0.61 (v1 +0.62; the gap is within the noise between runs), front-end +0.55, back-end +0.45.",
    "- v1.1 was v1 refitted on the production reader's own answers: tested, never used.",
    "",
    "## Now",
    version,
    headline(report),
    "",
    "## Limits",
    "- 158 promos, 85% from one publisher group.",
    "- A promo runs several page versions; the model matches one lead to a blended result.",
    "- Readers are an AI model; a few promos were recognised by the reader.",
    "- Re-runs (first sale more than 60 days after the mail month) pull worse and are reported apart, never judged.",
    "- Market direction alone does not predict pull.",
    "",
    "## Older lesson stores",
    "The OxfordHub analyzer's lessons (`learning-kb.json`, 804 promo lessons) and the vault *Promo Lessons* are **unverified, outcome-derived**: they were written after the results were known. They are kept for history and never used by the model or its readers.",
    "",
    "## Where it lives",
    "Console → Promo model (tracking and rules). Rules: one note per rule in this folder. Corrections of record: the note of that name.",
    "",
    FIREWALL_LINE,
    "",
  ].join("\n");
  assertNoMoney(body);
  return { key: MODEL_CARD_KEY, title: "Promo model: model card", body, meta: { productionVersion: production?.id ?? null } };
}

export function ruleNote(rule: PromoRule, status: RuleStatus, evidence: RuleEvidence | null, history: readonly RuleHistoryPoint[]): BrainNoteDraft {
  const live = evidence
    ? evidence.verdict === "not_measured"
      ? "Not measured from reader answers (it is not about the copy)."
      : `${VERDICT_LABELS[evidence.verdict]}: ${formatCorrelation(evidence.correlation)}${evidence.key ? ` on \`${evidence.key}\`` : ""}.`
    : "Not checked yet.";
  const recent = [...history].sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  const body = [
    `# Rule: ${rule.title}`,
    "",
    `**Status: ${RULE_STATUS_LABELS[status]}**${status === "retired" ? " (near zero on promos scored before mailing for two quarters)" : ""} · ${RULE_GROUP_LABELS[rule.group]} · scope: ${RULE_SCOPE_LABELS[rule.scope]}`,
    "",
    "## Evidence",
    `- Testbed: r = ${formatR(rule.r)} on ${rule.n} promos (${rule.source}).${rule.note ? ` ${rule.note}` : ""}`,
    `- Live (promos scored before mailing, 30-day results): ${live}`,
    ...(recent.length ? ["", "| Month | r | n |", "| --- | --- | --- |", ...recent.map((point) => `| ${point.month} | ${formatR(point.r)} | ${point.n} |`)] : []),
    "",
    "## Reader answers it reads",
    rule.answerKeys.length ? rule.answerKeys.map((key) => `\`${key}\``).join(", ") : "None.",
    "",
    "Correlation is with same-list pull rank (Spearman). A rule held when two independent readings agreed or when it held on promos launched after it was proposed. A rule near zero for two quarters is retired.",
    "",
    FIREWALL_LINE,
    "",
  ].join("\n");
  assertNoMoney(body);
  return { key: ruleKey(rule.id), title: `Promo rule: ${rule.title}`.slice(0, 200), body, meta: { ruleId: rule.id, status, history: recent } };
}

export function correctionsNote(): BrainNoteDraft {
  const body = [
    "# Promo model: corrections of record",
    "",
    "Mistakes found while building the model, written down so nobody repeats them.",
    "",
    "## OxfordHub's stored scores are not labels",
    "The old analyzer put outcome knowledge (calibration examples and lessons from promos whose results were known) into its scoring prompt. Its stored 1–10 scores therefore saw results. Never use them to train or judge a model. Its blind signal is about +0.21.",
    "",
    "## The header leak (+0.46 → +0.24)",
    "Catalog header lines in the copy files named the product code. A lead-only model looked like +0.46; after stripping headers, file paths, HTML and URLs it was +0.24. Clean the copy before any reader sees it.",
    "",
    "## Mail month, not first sale",
    "A code's timing is its earliest mail month (the publisher's rule). For 33 of 158 promos it differs from the first-sale month, and some copy on file is a later version. Tie each copy file to its promo code's mail month; fall back to the first-sale date when the copy names later events. Codes that first sell more than 60 days after their mail month are re-runs: reported apart, never judged.",
    "",
    "## Market direction alone does not predict",
    "S&P 500 direction over the prior 1, 3 or 12 months correlated about zero with front-end pull and only +0.09 to +0.13 with back-end pull (682 promos). A timeliness re-read with market facts did not improve the model (+0.61 with it, +0.62 without).",
    "",
    FIREWALL_LINE,
    "",
  ].join("\n");
  assertNoMoney(body);
  return { key: CORRECTIONS_KEY, title: "Promo model: corrections of record", body };
}

function corrLine(label: string, c: Correlation): string {
  return `| ${label} | ${c.status === "ok" ? `${formatR(c.r)} (${formatR(c.low)} to ${formatR(c.high)})` : "Not enough yet"} | ${c.n} |`;
}

const pct = (value: number) => `${Math.round(value * 100)}`;
const signedR = (r: number) => `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`;

export function trackingNote(report: TrackingReport, links: { consoleUrl?: string } = {}): BrainNoteDraft {
  const alarmLines = report.alarms.map((alarm) => `- ${alarm.state === "alarm" ? "**ALARM**" : alarm.state === "ok" ? "OK" : alarm.state === "not_checked" ? "Not checked" : "Not enough yet"}: ${alarm.label}. ${alarm.detail}`);
  const missLine = (miss: TrackingReport["misses"]["above"][number]) =>
    `| ${miss.creativeCode ?? "—"} | ${miss.product} | ${miss.bucket === "back_end" ? "back-end" : "front-end"} | ${miss.band} (${pct(miss.predicted)}th) | ${pct(miss.pullRank)}th | ${miss.gap > 0 ? "+" : "−"}${pct(Math.abs(miss.gap))} |`;
  const missTable = (rows: TrackingReport["misses"]["above"]) =>
    rows.length ? ["| Code | Product | Bucket | Predicted | Result rank | Gap |", "| --- | --- | --- | --- | --- | --- |", ...rows.map(missLine)] : ["None."];
  const body = [
    `# Promo model tracking: ${monthName(report.month)}`,
    "",
    `Promos scored before mailing and measured at 30 days: **${report.measured}**. Generated ${report.generatedAt.slice(0, 10)}.${links.consoleUrl ? ` Live page: ${links.consoleUrl}` : ""}`,
    "",
    "## Rolling correlation (latest 50 measured)",
    "| Score | r (95% range) | n |",
    "| --- | --- | --- |",
    corrLine("Final score", report.rolling.all),
    corrLine("Front-end", report.rolling.frontEnd),
    corrLine("Back-end", report.rolling.backEnd),
    corrLine("Copy only", report.parts.copy),
    corrLine("Product average only", report.parts.productAvg),
    corrLine("Head-to-head only", report.parts.h2h),
    corrLine("Within product", report.withinProduct),
    "",
    report.rolling.all.status === "ok" ? "" : "Below 30 measured promos no correlation is reported.",
    "",
    "## By model version",
    "Each prediction counts for the version that made it. Baseline: the version's own five-period backtest.",
    "",
    "| Version | Status | Live final score r | Baseline (all, front-end, back-end) | Measured |",
    "| --- | --- | --- | --- | --- |",
    ...report.byVersion.map((v) => `| ${v.version} | ${v.status ?? "unregistered"} | ${formatCorrelation(v.rolling.all)} | ${v.baseline ? `${signedR(v.baseline.final)}, ${v.baseline.frontEnd === null ? "—" : signedR(v.baseline.frontEnd)}, ${v.baseline.backEnd === null ? "—" : signedR(v.baseline.backEnd)}` : "—"} | ${v.measured} of ${v.predictions} |`),
    "",
    "## Average result rank by predicted band",
    ...report.bands.map((band) => `- ${band.band[0]!.toUpperCase()}${band.band.slice(1)}: ${band.avgPullRank === null ? "—" : band.avgPullRank.toFixed(2)} (${band.n} promos)`),
    "",
    "## Coverage",
    `- Promos first mailed this month: ${report.coverage.mailed ?? "unknown"}`,
    `- Scored before mailing: ${report.coverage.scoredBefore}`,
    `- Scored late: ${report.coverage.scoredLate}${report.coverage.lateShare === null ? "" : ` (${pct(report.coverage.lateShare)}%)`}`,
    `- With 30-day results: ${report.coverage.withResults} (${report.coverage.measuredThisMonth} this month)`,
    `- Re-runs (reported apart): ${report.coverage.reruns}`,
    `- Backtests this month (scored after mailing or from old copy; not tracked): ${report.coverage.backtests}`,
    "",
    "## Alarms",
    ...alarmLines,
    "",
    `## Biggest misses (${report.misses.from === "month" ? "measured this month" : "latest 50 measured"})`,
    "Did better than predicted:",
    "",
    ...missTable(report.misses.above),
    "",
    "Did worse than predicted:",
    "",
    ...missTable(report.misses.below),
    "",
    "Review the misses by hand each month: they are where new questions come from.",
    "",
    FIREWALL_LINE,
    "",
  ]
    .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
    .join("\n");
  assertNoMoney(body);
  return { key: trackingKey(report.month), title: `Promo model tracking: ${monthName(report.month)}`, body, meta: { report: { month: report.month, measured: report.measured, copyAddsNothing: report.copyAddsNothing } } };
}

/** Every rule note, given live evidence and history per rule. */
export function ruleNotes(evidence: ReadonlyMap<string, RuleEvidence>, history: ReadonlyMap<string, RuleHistoryPoint[]>, statusOf: (rule: PromoRule, history: RuleHistoryPoint[]) => RuleStatus): BrainNoteDraft[] {
  return RULES.map((rule) => {
    const points = history.get(rule.id) ?? [];
    return ruleNote(rule, statusOf(rule, points), evidence.get(rule.id) ?? null, points);
  });
}
