import type { CatalogModel } from "./catalog";
import { shortModelId } from "./catalog";
import type { Comparison } from "./data";
import { formatMs, formatUsd } from "./format";

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function Answer({ title, sub, status, error, output }: { title: string; sub: string; status: string; error?: string | null; output: string | null }) {
  return (
    <article className="flex min-w-0 flex-col rounded-lg border border-line bg-white p-2">
      <p className="truncate text-xs font-semibold">{title}</p>
      <p className="mb-1 text-xs tabular-nums text-muted">{sub}</p>
      {status !== "ok" ? <p className="mb-1 text-xs text-[#912018]">{error ?? "Failed"}</p> : null}
      <pre className="max-h-72 min-h-16 flex-1 overflow-auto whitespace-pre-wrap rounded bg-canvas p-2 text-xs">{output ?? "(no answer)"}</pre>
    </article>
  );
}

/** One comparison: a summary per model (answered, time, cost), and the answers side by side per request. */
export function ComparisonView({ comparison, models, requestsPerMonth }: { comparison: Comparison; models: CatalogModel[]; requestsPerMonth: number }) {
  const names = new Map(models.map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(shortModelId(id)) ?? id;
  const original = {
    model: comparison.requests[0]?.model ?? "",
    ok: comparison.requests.filter((r) => r.status === "ok").length,
    time: avg(comparison.requests.map((r) => r.latencyMs)),
    cost: avg(comparison.requests.flatMap((r) => (r.costUsd === null ? [] : [r.costUsd]))),
  };
  const summary = comparison.models.map((m) => {
    const runs = [...m.runs.values()];
    return {
      model: m.model,
      ok: runs.filter((r) => r.status === "ok").length,
      total: runs.length,
      time: avg(runs.map((r) => r.latencyMs)),
      cost: avg(runs.flatMap((r) => (r.costUsd === null ? [] : [r.costUsd]))),
    };
  });
  const cheapest = Math.min(...summary.flatMap((s) => (s.cost === null || s.ok === 0 ? [] : [s.cost])));
  const fastest = Math.min(...summary.flatMap((s) => (s.time === null || s.ok === 0 ? [] : [s.time])));

  return (
    <div className="space-y-3 rounded-xl border border-line bg-white p-4">
      <p className="text-xs text-muted">
        {comparison.at.toISOString().slice(0, 16).replace("T", " ")} UTC · {comparison.requests.length} real request{comparison.requests.length === 1 ? "" : "s"}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr className="text-left text-xs text-muted">
              <th className="px-2 py-2 font-semibold">Model</th>
              <th className="px-2 py-2 font-semibold">Answered</th>
              <th className="px-2 py-2 font-semibold">Avg time</th>
              <th className="px-2 py-2 font-semibold">Avg cost per request</th>
              <th className="px-2 py-2 font-semibold">Cost per month</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line bg-canvas/50">
              <td className="px-2 py-2">
                <span className="font-medium">{nameOf(original.model)}</span> <span className="text-xs text-muted">(original answers)</span>
              </td>
              <td className="px-2 py-2 tabular-nums">
                {original.ok}/{comparison.requests.length}
              </td>
              <td className="px-2 py-2 tabular-nums">{formatMs(original.time)}</td>
              <td className="px-2 py-2 tabular-nums">{formatUsd(original.cost)}</td>
              <td className="px-2 py-2 tabular-nums">{original.cost === null || !requestsPerMonth ? "—" : formatUsd(original.cost * requestsPerMonth)}</td>
            </tr>
            {summary.map((s) => (
              <tr key={s.model} className="border-b border-line last:border-0">
                <td className="px-2 py-2 font-medium">{nameOf(s.model)}</td>
                <td className={`px-2 py-2 tabular-nums ${s.ok < s.total ? "font-semibold text-[#912018]" : ""}`}>
                  {s.ok}/{s.total}
                </td>
                <td className="px-2 py-2 tabular-nums">
                  {formatMs(s.time)}
                  {s.time === fastest && summary.length > 1 ? <span className="ml-1 text-xs text-[#067647]">fastest</span> : null}
                </td>
                <td className="px-2 py-2 tabular-nums">
                  {formatUsd(s.cost)}
                  {s.cost === cheapest && summary.length > 1 ? <span className="ml-1 text-xs text-[#067647]">cheapest</span> : null}
                </td>
                <td className="px-2 py-2 tabular-nums">{s.cost === null || !requestsPerMonth ? "—" : formatUsd(s.cost * requestsPerMonth)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium text-accent">Read the answers side by side ›</summary>
        <div className="mt-3 space-y-4">
          {comparison.requests.map((request, i) => (
            <div key={request.id} className="space-y-2">
              <p className="text-xs text-muted">
                <span className="font-semibold text-ink">Request {i + 1}:</span> {request.preview || "(no preview)"}
              </p>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                <Answer title={`${nameOf(request.model)} (original)`} sub={`${formatMs(request.latencyMs)} · ${formatUsd(request.costUsd)}`} status={request.status} output={request.output} />
                {comparison.models.map((m) => {
                  const run = m.runs.get(request.id);
                  return run ? (
                    <Answer key={m.model} title={nameOf(m.model)} sub={`${formatMs(run.latencyMs)} · ${formatUsd(run.costUsd)}`} status={run.status} error={run.error} output={run.output} />
                  ) : null;
                })}
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
