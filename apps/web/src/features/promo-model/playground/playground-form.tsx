"use client";

/**
 * Promo Model → Playground: the run form. Picks a reader per part, the stage (screening or full test), the sample and
 * runs; shows the estimated cost of both stages live; and asks for a confirm click that names the cost before the run
 * is queued. The server checks everything again (prepare.ts).
 */
import { useState } from "react";
import { DEFAULT_CAP_USD, estimateCost, formatUsd, MAX_CAP_USD, type GroupSize, type Pricing, type PromoSize } from "./cost";
import { PART_LABELS, PLAYGROUND_PARTS, PRODUCTION_READER, STORED, type PlaygroundModels, type PlaygroundPart } from "./models";
import { runMinutes, sampleFor, sampleSize, sizeWarning } from "./prepare";
import { STAGE_DEFAULTS, type Stage } from "./run-config";

export type Choice = { id: string; label: string };

export function PlaygroundForm(props: {
  action: (formData: FormData) => void | Promise<void>;
  sizes: PromoSize[];
  groupSizes: GroupSize[];
  choices: Choice[];
  pricing: Pricing;
  isPlatformAdmin: boolean;
  monthLeftUsd: number;
  disabled: string | null;
  initialModel?: string;
}) {
  const pool = props.sizes.length;
  const [screen, setScreen] = useState(true);
  const stage: Stage = screen ? "screening" : "full";
  const start = props.initialModel ?? PRODUCTION_READER;
  const [models, setModels] = useState<PlaygroundModels>({ r1: start, r2: start, opening: start, h2h: start });
  const [nText, setNText] = useState("");
  const [seed, setSeed] = useState("1");
  const [runsText, setRunsText] = useState("");
  const [cap, setCap] = useState(String(DEFAULT_CAP_USD));
  const [hypothesis, setHypothesis] = useState("");
  const [confirming, setConfirming] = useState(false);

  const runs = Number.parseInt(runsText, 10) || STAGE_DEFAULTS[stage].runs;
  const n = sampleSize(stage, nText || null, pool);
  const estimateFor = (size: number, r: number) => {
    const sample = sampleFor({ sizes: props.sizes, groupSizes: props.groupSizes }, size, Number(seed) || 1);
    return estimateCost({ promos: sample.promos, groups: sample.groups, models, runs: r, pricing: props.pricing });
  };
  // Cheap arithmetic over at most a few hundred promos: recomputed on every change.
  const current = estimateFor(n, runs);
  // A model with no listed price would read as $0.00: say so instead.
  const costText = (e: { usd: number; missingPrice: string[] }) => (e.missingPrice.length ? "price not listed" : formatUsd(e.usd));
  const about = (e: { usd: number; missingPrice: string[] }) => (e.missingPrice.length ? "price not listed" : `about ${formatUsd(e.usd)}`);
  const screeningCost = about(estimateFor(Math.min(pool, 20), 1));
  const fullCost = about(estimateFor(pool, 2));
  const capUsd = props.isPlatformAdmin ? Math.min(MAX_CAP_USD, Math.max(1, Number(cap) || DEFAULT_CAP_USD)) : DEFAULT_CAP_USD;
  const overCap = current.usd > capUsd;
  const overBudget = current.usd > props.monthLeftUsd;
  const warning = sizeWarning(stage, n, pool);
  const min = Math.min(STAGE_DEFAULTS[stage].min, pool);
  const tooSmall = n < min;

  const setModel = (part: PlaygroundPart, value: string) => {
    setModels((m) => ({ ...m, [part]: value }));
    setConfirming(false);
  };
  const field = "mt-1 block w-full rounded-md border border-line bg-white px-2 py-1.5 text-sm";

  return (
    <form action={props.action} className="space-y-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold text-ink">Reader for each part</legend>
        {PLAYGROUND_PARTS.map((part) => (
          <label key={part} className="block text-sm">
            <span className="text-muted">{PART_LABELS[part]}</span>
            <select name={`model_${part}`} value={models[part]} onChange={(e) => setModel(part, e.target.value)} className={field}>
              <option value={STORED}>Keep the production readers' stored answers (no cost)</option>
              {props.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} · {c.id}
                </option>
              ))}
            </select>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2 rounded-lg border border-line p-3">
        <legend className="px-1 text-sm font-semibold text-ink">Stage</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={screen} onChange={(e) => (setScreen(e.target.checked), setConfirming(false), setRunsText(""), setNText(""))} className="mt-1" />
          <span>
            <strong>Screen first</strong> (cheap): {Math.min(pool, 20)} promos, one run, <strong>{screeningCost}</strong>. Shows how closely the
            answers agree with the production readers, plus a rough check against real results (20 promos are too few to trust it).
          </span>
        </label>
        <p className="text-sm text-muted">
          Untick for the <strong>full test</strong>: all {pool} promos, two runs, the five-period time split: <strong>{fullCost}</strong>. Only
          this number counts.
        </p>
        <input type="hidden" name="stage" value={stage} />
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="text-muted">Promos (default {stage === "screening" ? Math.min(20, pool) : `all ${pool}`}; at least {min})</span>
          <input name="n" inputMode="numeric" value={nText} placeholder={String(stage === "screening" ? Math.min(20, pool) : pool)} onChange={(e) => (setNText(e.target.value.replace(/\D/g, "")), setConfirming(false))} className={field} />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Runs per promo (1–3, default {STAGE_DEFAULTS[stage].runs})</span>
          <input name="runs" inputMode="numeric" value={runsText} placeholder={String(STAGE_DEFAULTS[stage].runs)} onChange={(e) => (setRunsText(e.target.value.replace(/[^1-3]/g, "").slice(0, 1)), setConfirming(false))} className={field} />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Sample set (same number = same promos)</span>
          <input name="seed" inputMode="numeric" value={seed} onChange={(e) => (setSeed(e.target.value.replace(/\D/g, "").slice(0, 5)), setConfirming(false))} className={field} />
        </label>
      </div>
      {warning ? <p className="rounded-md bg-[#fffbeb] px-3 py-2 text-sm text-[#92400e]">{warning}</p> : null}

      <label className="block text-sm">
        <span className="text-muted">What are you testing? (optional; filled in for you)</span>
        <input name="hypothesis" value={hypothesis} maxLength={500} onChange={(e) => setHypothesis(e.target.value)} placeholder="e.g. Gemini reads the opening better than Claude" className={field} />
      </label>

      {props.isPlatformAdmin ? (
        <label className="block max-w-xs text-sm">
          <span className="text-muted">Spending cap for this run, $ (admins; default {DEFAULT_CAP_USD}, up to {MAX_CAP_USD})</span>
          <input name="cap" inputMode="numeric" value={cap} onChange={(e) => (setCap(e.target.value.replace(/\D/g, "")), setConfirming(false))} className={field} />
        </label>
      ) : null}

      <div className="rounded-lg border border-line bg-canvas p-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span>
            Estimated cost of this {stage === "screening" ? "screening" : "full test"}: <strong className="text-base">{costText(current)}</strong>
          </span>
          <span className="text-xs text-muted">
            cap {formatUsd(capUsd)} per run · {formatUsd(Math.max(0, props.monthLeftUsd))} left this month · about {runMinutes(current)} min
          </span>
        </div>
        <ul className="mt-2 grid gap-1 text-xs text-muted sm:grid-cols-2">
          {PLAYGROUND_PARTS.map((p) => (
            <li key={p}>
              {PART_LABELS[p]}: {models[p] === STORED ? "stored answers, no cost" : `${current.byPart[p].requests} requests, ~${Math.round(current.byPart[p].inputTokens / 1000).toLocaleString("en-US")}k tokens in, ${formatUsd(current.byPart[p].usd)}`}
            </li>
          ))}
        </ul>
        {current.missingPrice.length ? <p className="mt-2 text-[#912018]">No price listed for {current.missingPrice.join(", ")}.</p> : null}
        {overCap ? <p className="mt-2 text-[#912018]">Over the {formatUsd(capUsd)} cap per run.{props.isPlatformAdmin ? " Raise the cap above to run it." : " A platform admin can raise the cap."}</p> : null}
        {overBudget ? <p className="mt-2 text-[#912018]">Over what is left of this month's budget. A platform admin can raise the monthly budget.</p> : null}
      </div>

      <input type="hidden" name="confirmedUsd" value={confirming ? current.usd.toFixed(4) : ""} />
      {props.disabled ? (
        <p className="text-sm text-[#912018]">{props.disabled}</p>
      ) : !confirming ? (
        <button
          type="button"
          disabled={overCap || overBudget || tooSmall || current.missingPrice.length > 0}
          onClick={() => setConfirming(true)}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Review and run
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#fcd34d] bg-[#fffbeb] p-3 text-sm">
          <span>
            This spends about <strong>{formatUsd(current.usd)}</strong> on OpenRouter (at most {formatUsd(capUsd)}).
          </span>
          <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white">
            Run for about {formatUsd(current.usd)}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="text-sm font-medium text-accent">
            Cancel
          </button>
        </div>
      )}
    </form>
  );
}
