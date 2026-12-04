/**
 * Runs one blind reading through `@pubcommand/ai` and validates the answer. No database writes here: a caller
 * that stores readings passes `save`, which gets one row-shaped object per successful run.
 *
 * Determinism: the API takes no temperature on the default model (claude-opus-5-5 rejects sampling
 * parameters, and `runStructured` has no such option), so each reading runs twice at a fixed, low or medium
 * effort and the two runs are averaged (plan §3.2). `runTwice` reports how far they agree.
 */
import { createHash } from "node:crypto";
import { runStructured, runStructuredOpenRouter, type AiUsage } from "@pubcommand/ai";
import { buildBlindRequest, type BlindInput, type BlindRequest } from "./firewall";
import { QUESTIONS, validateAnswers, validateH2h, type Answers, type ReaderPart } from "./rubrics";

/** Whitespace-normalised cleaned text, the basis of `copyHash`. */
export function normalizeCopy(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** sha256 (hex) of the normalised cleaned copy: which text a stored reading was made from. */
export function copyHash(text: string): string {
  return createHash("sha256").update(normalizeCopy(text)).digest("hex");
}

/** The hash stored with a reading: the copy, the group's excerpts in the caller's order, or the page bytes. */
export function inputHash<P extends ReaderPart>(part: P, input: BlindInput[P]): string {
  if (part === "h2h") {
    const items = (input as BlindInput["h2h"]).items;
    return copyHash(items.map((i) => (typeof i.excerpt === "string" ? i.excerpt : `${i.excerpt.opening}\n${i.excerpt.closing}`)).join("\n␞\n"));
  }
  if (part === "transcribe") {
    const t = input as BlindInput["transcribe"];
    const h = createHash("sha256");
    if ("pdf" in t) h.update(t.pdf.base64);
    else for (const p of t.pages) h.update(p.base64);
    return h.digest("hex");
  }
  return copyHash((input as { copy: string }).copy);
}

export type H2hAnswers = { group: string[]; ranking: string[]; confidence: number; why_top: string; why_bottom: string };

export type SavedReading = {
  part: ReaderPart;
  rubricVersion: string;
  readerModel: string;
  run: number;
  answers: Answers | H2hAnswers;
  inputTokens: number;
  outputTokens: number;
  /** Dollars when the provider reports it (OpenRouter); null otherwise. Not stored on the reading. */
  costUsd?: number | null;
  copyHash: string;
};

export type ReadingResult<A = Answers | H2hAnswers> =
  | { status: "ok"; answers: A; usage: AiUsage; rubricVersion: string; readerModel: string; run: number; copyHash: string; inputNotes: BlindRequest["inputNotes"] }
  | { status: "failed" | "unavailable"; reason: string; usage?: AiUsage; rubricVersion: string; run: number };

export type RunReadingOptions<P extends ReaderPart> = {
  part: P;
  input: BlindInput[P];
  model?: string;
  /** 1 or 2. For head-to-head it is also the shuffle seed unless the input gives one. */
  run: number;
  /** A promo being scored now (not a past promo): lets the second reading search the web for timeliness. */
  current?: boolean;
  /**
   * Where the request goes: Anthropic's API (production, the default) or OpenRouter (the console's reader playground;
   * `model` is then an OpenRouter id such as `google/gemini-4-carbon`). Either way the request is the same
   * `buildBlindRequest` output and the answer goes through the same checks.
   */
  via?: "anthropic" | "openrouter";
  /**
   * OpenRouter only: which key (`background` for jobs; packages/ai openRouterKeyName) and the time after which no
   * attempt or retry starts (the playground job's hard deadline).
   */
  openRouter?: { purpose?: "main" | "background"; deadline?: number };
  save?: (reading: SavedReading) => Promise<void> | void;
  /** The AI feature the call is logged under (default `promo-model.reader`; promo drafts use `promo-drafts.reader`, which keeps no copy). */
  feature?: "promo-model.reader" | "promo-drafts.reader";
};

export async function runReading<P extends ReaderPart>(opts: RunReadingOptions<P>): Promise<ReadingResult> {
  let input = opts.input;
  if (opts.part === "r2") input = { ...(input as BlindInput["r2"]), current: opts.current === true } as BlindInput[P];
  if (opts.part === "h2h") {
    const h = input as BlindInput["h2h"];
    input = { items: h.items, shuffleSeed: h.shuffleSeed ?? opts.run } as BlindInput[P];
  }
  const request = buildBlindRequest(opts.part, input);
  const call = {
    // Locked on the AI Models page: the readers are calibrated on their model (change it through the Playground).
    feature: opts.feature ?? "promo-model.reader",
    system: request.system,
    input: request.input,
    schema: request.schema,
    effort: request.effort,
    maxTokens: request.maxTokens,
    ...(request.webSearch ? { webSearch: request.webSearch } : {}),
  };
  const result =
    opts.via === "openrouter"
      ? await runStructuredOpenRouter<unknown>({ ...call, model: opts.model ?? "", title: "PubCommand reader playground" }, { ...(opts.openRouter?.purpose ? { purpose: opts.openRouter.purpose } : {}), ...(opts.openRouter?.deadline ? { deadline: opts.openRouter.deadline } : {}) })
      : await runStructured<unknown>({ ...call, ...(opts.model ? { model: opts.model } : {}) });
  const base = { rubricVersion: request.rubricVersion, run: opts.run };
  if (result.status !== "ok") return { status: result.status, reason: result.reason, ...("usage" in result && result.usage ? { usage: result.usage } : {}), ...base };

  let answers: Answers | H2hAnswers;
  if (opts.part === "h2h") {
    const order = request.order ?? [];
    const v = validateH2h(result.data, order.length);
    if (!v.ok) return { status: "failed", reason: `The judge's answer did not check out (${v.problem}).`, usage: result.usage, ...base };
    answers = { group: order, ranking: v.answers.ranking.map((n) => order[n - 1]!), confidence: v.answers.confidence, why_top: v.answers.why_top, why_bottom: v.answers.why_bottom };
  } else {
    const v = validateAnswers(opts.part as Exclude<ReaderPart, "h2h">, result.data);
    if (!v.ok) return { status: "failed", reason: `The reader's answer did not check out (${v.problem}).`, usage: result.usage, ...base };
    answers = v.answers;
  }
  const readerModel = result.usage.model || opts.model || "default";
  const hash = inputHash(opts.part, opts.input);
  if (opts.save) {
    await opts.save({
      part: opts.part, rubricVersion: request.rubricVersion, readerModel, run: opts.run, answers,
      inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, costUsd: result.usage.costUsd ?? null, copyHash: hash,
    });
  }
  return { status: "ok", answers, usage: result.usage, readerModel, copyHash: hash, inputNotes: request.inputNotes, ...base };
}

// ---------------------------------------------------------------------------------------------------------
// Two runs and their agreement

export type QuestionAgreement = { a: string | number; b: string | number; same: boolean; diff?: number };

export type Agreement = {
  perQuestion: Record<string, QuestionAgreement>;
  /** Share of scored questions with the same answer. */
  exact: number;
  /** Share of numeric questions within 1 point. */
  within1: number;
};

/** Per-question agreement between two runs on the same promo. Free-text answers are skipped. */
export function agreement(part: Exclude<ReaderPart, "h2h" | "transcribe">, a: Answers, b: Answers): Agreement {
  const perQuestion: Record<string, QuestionAgreement> = {};
  let same = 0, scored = 0, near = 0, numeric = 0;
  for (const q of QUESTIONS[part]) {
    if (q.kind === "text") continue;
    const x = a[q.key]!, y = b[q.key]!;
    const entry: QuestionAgreement = { a: x, b: y, same: x === y };
    scored += 1;
    if (entry.same) same += 1;
    if (q.kind === "int") {
      entry.diff = Math.abs(Number(x) - Number(y));
      numeric += 1;
      if (entry.diff <= 1) near += 1;
    }
    perQuestion[q.key] = entry;
  }
  return { perQuestion, exact: scored ? same / scored : 1, within1: numeric ? near / numeric : 1 };
}

/** Two head-to-head runs disagree on the top pick: report the group as too close to call. */
export function tooCloseToCall(run1: Pick<H2hAnswers, "ranking">, run2: Pick<H2hAnswers, "ranking">): boolean {
  return run1.ranking[0] !== run2.ranking[0];
}

/** Spearman correlation of two rankings of the same labels (1 = identical order). */
export function rankAgreement(r1: readonly string[], r2: readonly string[]): number {
  const n = r1.length;
  if (n < 2 || r2.length !== n) return n === r2.length ? 1 : 0;
  const pos = new Map(r2.map((label, i) => [label, i]));
  let d2 = 0;
  r1.forEach((label, i) => {
    const j = pos.get(label);
    d2 += j === undefined ? n * n : (i - j) ** 2;
  });
  return 1 - (6 * d2) / (n * (n * n - 1));
}

export type TwiceResult = {
  runs: [ReadingResult, ReadingResult];
  agreement?: Agreement;
  h2h?: { topSame: boolean; tooCloseToCall: boolean; rankAgreement: number };
};

/** Two independent runs (run 1 and run 2, in parallel). Agreement is reported when both succeed. */
export async function runTwice<P extends ReaderPart>(opts: Omit<RunReadingOptions<P>, "run">): Promise<TwiceResult> {
  const runs = (await Promise.all([runReading({ ...opts, run: 1 }), runReading({ ...opts, run: 2 })])) as [ReadingResult, ReadingResult];
  const [a, b] = runs;
  if (a.status !== "ok" || b.status !== "ok") return { runs };
  if (opts.part === "h2h") {
    const x = a.answers as H2hAnswers, y = b.answers as H2hAnswers;
    const close = tooCloseToCall(x, y);
    return { runs, h2h: { topSame: !close, tooCloseToCall: close, rankAgreement: rankAgreement(x.ranking, y.ranking) } };
  }
  if (opts.part === "transcribe") return { runs };
  return { runs, agreement: agreement(opts.part as Exclude<ReaderPart, "h2h" | "transcribe">, a.answers as Answers, b.answers as Answers) };
}
