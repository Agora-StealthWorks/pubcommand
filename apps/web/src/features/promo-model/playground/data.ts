/** Console → Promo Model → Playground: everything the page shows, loaded on the server. */
import { listOpenRouterModels, openRouterConfigured, type OpenRouterModel } from "@pubcommand/ai";
import { monthToDate, readMonthlyBudget } from "./budget";
import { type Pricing } from "./cost";
import { READER_CHOICES } from "./models";
import { pricingOf } from "./prepare";
import { combinationKey, listExperiments, withRealResults, type ExperimentRow } from "./run";
import { loadPlaygroundSet, type PlaygroundSet } from "./sample";
import { readWatchState, type WatchState } from "./watch";

export type PlaygroundPage = {
  set: PlaygroundSet | null;
  setError: string | null;
  available: OpenRouterModel[] | null;
  choices: { id: string; label: string }[];
  pricing: Pricing;
  experiments: ExperimentRow[];
  combinationsTried: number;
  budget: number;
  spent: number;
  watch: WatchState;
  /** The key the Playground's readings use (background job): its plain label and variable name, never the value. */
  openRouterKey: { name: string; label: string } | null;
};

/** Median of a list (null when empty). */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export async function loadPlaygroundPage(): Promise<PlaygroundPage> {
  const [setResult, available, experiments, budget, spent, watch] = await Promise.all([
    loadPlaygroundSet().then((set) => ({ set, error: null }), (error: unknown) => ({ set: null, error: error instanceof Error ? error.message : "Could not load the promos." })),
    listOpenRouterModels().catch(() => null),
    listExperiments(),
    readMonthlyBudget(),
    monthToDate(),
    readWatchState(),
  ]);
  // Older finished screening runs: "Matches real results" from their stored answers (no readings, nothing saved).
  const rows = await withRealResults(experiments, setResult.set).catch(() => experiments);
  const byId = new Map((available ?? []).map((m) => [m.id, m]));
  const extra = watch.newModels.filter((m) => !READER_CHOICES.some((c) => c.id === m.id)).map((m) => ({ id: m.id, label: `${m.name} (new)` }));
  const choices = [...READER_CHOICES, ...extra].filter((c) => !available || byId.get(c.id)?.structured);
  return {
    set: setResult.set,
    setError: setResult.error,
    available,
    choices,
    pricing: available ? pricingOf(available) : {},
    experiments: rows,
    combinationsTried: new Set(rows.map((e) => combinationKey(e.config.models))).size,
    budget,
    spent,
    watch,
    openRouterKey: openRouterConfigured("background"),
  };
}
