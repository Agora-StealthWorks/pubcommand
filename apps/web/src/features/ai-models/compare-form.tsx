"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { CatalogModel } from "./catalog";
import { ModelPicker } from "./model-picker";

const usd = (v: number | null) => (v === null ? "—" : v === 0 ? "$0" : v < 0.01 ? `$${v.toFixed(4)}` : v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString("en-US")}`);
const perM = (v: number) => (v < 1 ? `$${v.toFixed(2)}` : `$${v.toFixed(v < 10 ? 2 : 0)}`);

function estimate(model: CatalogModel | undefined, avgIn: number, avgOut: number): number | null {
  if (!model || (!avgIn && !avgOut)) return null;
  return (avgIn * model.inPerM + avgOut * model.outPerM) / 1_000_000;
}

function RunButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} className="min-h-10 rounded-md bg-[#1e3a8a] px-4 text-sm font-medium text-white hover:bg-[#1e40af] disabled:opacity-50">
      {pending ? "Waiting for the models… (up to a few minutes)" : "Run comparison"}
    </button>
  );
}

/**
 * Compare models for one feature: pick up to three, see each one's price and estimated cost per request and per month
 * (from this feature's real average tokens), then run them on the feature's latest real requests.
 */
export function CompareForm({
  action,
  feature,
  models,
  current,
  claudeOnly,
  avgIn,
  avgOut,
  actualPerRequest,
  requestsPerMonth,
  replayable,
  defaults,
}: {
  action: (formData: FormData) => Promise<void>;
  feature: string;
  models: CatalogModel[];
  current: string;
  claudeOnly?: boolean;
  avgIn: number;
  avgOut: number;
  actualPerRequest: number | null;
  requestsPerMonth: number;
  replayable: number;
  defaults: string[];
}) {
  const [picks, setPicks] = useState<string[]>(defaults);
  const byId = new Map(models.map((m) => [m.id, m]));
  const currentModel = byId.get(current);
  const currentEstimate = actualPerRequest ?? estimate(currentModel, avgIn, avgOut);
  // "vs now" compares like with like: list-price estimates for both (the actual average includes caching discounts).
  const currentListEstimate = estimate(currentModel, avgIn, avgOut) ?? currentEstimate;
  const rows = [
    { key: "current", id: current, label: "Now", perRequest: currentEstimate, model: currentModel, actual: actualPerRequest !== null },
    ...picks.filter(Boolean).map((id, i) => ({ key: `${i}-${id}`, id, label: "Try", perRequest: estimate(byId.get(id), avgIn, avgOut), model: byId.get(id), actual: false })),
  ];
  const sizes = [1, 3, 5].filter((n) => n === 1 || n <= Math.max(1, replayable));

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="feature" value={feature} />
      <div className="grid gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="min-w-0">
            <p className="mb-1 text-xs font-medium text-muted">Model {i + 1}</p>
            <ModelPicker
              name="model"
              models={models}
              value={picks[i] ?? ""}
              allowEmpty={i > 0}
              claudeOnly={claudeOnly}
              label={`Model ${i + 1} to compare`}
              align={i === 2 ? "right" : "left"}
              onChange={(id) => setPicks((p) => Object.assign([...p], { [i]: id }))}
            />
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr className="text-left text-xs text-muted">
              <th className="px-2 py-2 font-semibold" />
              <th className="px-2 py-2 font-semibold">Model</th>
              <th className="px-2 py-2 font-semibold">Price per 1M tokens (in / out)</th>
              <th className="px-2 py-2 font-semibold">Cost per request</th>
              <th className="px-2 py-2 font-semibold">Cost per month</th>
              <th className="px-2 py-2 font-semibold">vs now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const diff = row.key !== "current" && row.perRequest !== null && currentListEstimate ? row.perRequest / currentListEstimate : null;
              return (
                <tr key={row.key} className="border-b border-line last:border-0">
                  <td className="px-2 py-2 text-xs text-muted">{row.label}</td>
                  <td className="px-2 py-2">
                    <span className="font-medium">{row.model?.name ?? row.id}</span>
                    {row.model ? <span className="block text-xs text-muted">{row.model.vendor}</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{row.model ? `${perM(row.model.inPerM)} / ${perM(row.model.outPerM)}` : "—"}</td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                    {usd(row.perRequest)}
                    <span className="block text-xs text-muted">{row.actual ? "actual average" : row.perRequest === null ? "" : "estimate"}</span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{row.perRequest === null || !requestsPerMonth ? "—" : usd(row.perRequest * requestsPerMonth)}</td>
                  <td className={`whitespace-nowrap px-2 py-2 tabular-nums ${diff === null ? "" : diff < 0.95 ? "text-[#067647]" : diff > 1.05 ? "text-[#912018]" : ""}`}>
                    {diff === null ? "" : diff < 0.95 ? `${Math.round((1 - diff) * 100)}% cheaper` : diff > 1.05 ? `${diff >= 10 ? Math.round(diff) : diff.toFixed(1)}× the cost` : "about the same"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-muted">
          {avgIn || avgOut
            ? `Estimates use this feature's average request (${Math.round(avgIn).toLocaleString("en-US")} tokens in, ${Math.round(avgOut).toLocaleString("en-US")} out) and about ${Math.round(requestsPerMonth).toLocaleString("en-US")} requests a month. Prompt caching can make real costs lower.`
            : "Estimates appear once this feature has been used (they use its average request size)."}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <label className="flex items-center gap-2 text-sm">
          Test on the latest
          <select name="requests" defaultValue={String(Math.min(3, sizes[sizes.length - 1] ?? 1))} className="min-h-10 rounded-md border border-line bg-white px-2 text-sm">
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n} real request{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <RunButton disabled={!replayable || !picks.some(Boolean)} />
      </div>
      <p className="text-xs text-muted">
        {replayable
          ? "Each picked model answers the same real requests this feature handled. You'll see their answers, time and real cost next to what the current model said. Nothing in the app changes."
          : "No request of this feature can be re-sent yet (requests with a PDF or image can't be). Use the feature once, then compare. The price estimates above work now."}
      </p>
    </form>
  );
}
