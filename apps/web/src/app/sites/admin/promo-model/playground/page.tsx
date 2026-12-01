import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { setPlaygroundBudget, startPlaygroundRun } from "@/features/promo-model/playground/actions";
import { DEFAULT_CAP_USD, formatUsd } from "@/features/promo-model/playground/cost";
import { loadPlaygroundPage, median } from "@/features/promo-model/playground/data";
import { describeModels, STORED } from "@/features/promo-model/playground/models";
import { PlaygroundForm } from "@/features/promo-model/playground/playground-form";
import type { ExperimentRow } from "@/features/promo-model/playground/run";
import type { FullResults, PartDelta, ScreeningResults } from "@/features/promo-model/playground/score";
import { loadTracking } from "@/features/promo-model/run-brain";
import { InfoTip } from "@/features/promo-model/ui/info-tip";
import { MIN_MEASURED } from "@/features/promo-model/tracking";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2 align-top";
const signed = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`);
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
const date = (d: Date) => d.toISOString().slice(0, 10);

function Delta({ d }: { d: PartDelta | undefined }) {
  if (!d || d.delta === null) return <span className="text-muted">—</span>;
  if (d.noise) return <span className="text-muted" title="Under 0.05: within noise">{signed(d.delta)} <span className="text-xs">within noise</span></span>;
  return <span className={d.delta > 0 ? "font-semibold text-[#067647]" : "font-semibold text-[#912018]"}>{signed(d.delta)}</span>;
}

const STATUS: Record<string, string> = { queued: "Queued", running: "Reading", done: "Done", failed: "Failed", stopped: "Stopped", capped: "Stopped at the cap" };

const MATCH_TIP =
  "How well the run's ranking of the promos matches how they really sold, from +1 (same order) through 0 (a coin toss). Technically: the Spearman rank correlation (ρ), averaged over the five-period time split. FE = front-end, BE = back-end.";
const VS_TIP = "The run's number minus the production readers' number on the same promos. Differences under 0.05 are within noise and shown grey.";
const SELF_TIP = "Whether the readers give the same answers when they read the same promo twice (run 1 against run 2, rank correlation ρ). Higher is steadier.";
const AGREE_TIP =
  "How closely the new readers' answers follow the production readers' stored answers: the average per-question rank correlation (ρ) and the share of identical answers. No sales numbers are used.";

function StatusCell({ e }: { e: ExperimentRow }) {
  const m = e.metrics;
  const progress = m.calls.total ? ` ${m.calls.done}/${m.calls.total}` : "";
  return (
    <span title={m.error ?? undefined}>
      {STATUS[m.status] ?? m.status}
      {m.status === "running" || m.status === "queued" ? <span className="text-xs text-muted">{progress}</span> : null}
      {m.error ? <span className="block max-w-[14rem] whitespace-normal text-xs text-[#912018]">{m.error}</span> : null}
    </span>
  );
}

const costPerPromo = (e: ExperimentRow) => (e.config.sample.n ? formatUsd(e.metrics.costUsd / e.config.sample.n) : "—");
const latency = (e: ExperimentRow) => {
  const m = median(e.metrics.latencies ?? []);
  return m === null ? "—" : `${m.toFixed(1)} s`;
};
const selfText = (s: FullResults["selfAgreement"] | undefined) => {
  const parts = (["r1", "r2", "opening", "h2h"] as const).filter((p) => s?.[p] !== undefined && s?.[p] !== null);
  return parts.length ? parts.map((p) => `${p} ${signed(s![p])}`).join(", ") : "—";
};

export default async function PromoModelPlaygroundPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; model?: string }> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const query = await searchParams;
  const isAdmin = staff.role === "SUPER_ADMIN" || staff.role === "ADMIN";
  const [page, tracking] = await Promise.all([loadPlaygroundPage(), loadTracking().catch(() => null)]);
  const { set } = page;
  const full = page.experiments.filter((e) => e.config.stage !== "screening");
  const screening = page.experiments.filter((e) => e.config.stage === "screening");
  const disabled = !page.openRouterKey
    ? "OpenRouter is not set up on this server: add OPENROUTER_API_BG_KEY (or OPENROUTER_API_KEY) in Railway to run tests."
    : !page.available
      ? "OpenRouter's model list could not be read just now; try again in a minute."
      : !set || set.problem
        ? (page.setError ?? set?.problem ?? "No promos to read.")
        : null;
  const winners = full.filter((e) => e.metrics.results?.stage === "full" && (e.metrics.results as FullResults).winner);
  const live = tracking?.report.rolling.all;

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />

      <section className="max-w-4xl space-y-1 text-sm text-ink">
        <p>Try other AI models as the promo <strong>readers</strong> and see whether the model would predict sales better with their answers.</p>
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-accent">How it works ›</summary>
          <p className="mt-2">
            Each run re-reads promos through the same blind reader pipeline as production (the readers never see results), then scores them with the production
            model&apos;s method.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          <li>
            <strong className="text-ink">{set ? set.poolSize : 0} promos have copy and a result</strong>
            {set ? ` (${set.bySource.testbed} from the model's testbed, ${set.bySource.production + set.bySource.productionWithoutBaseline} from production)` : ""}.{" "}
            {set?.bySource.productionWithoutBaseline ? `${set.bySource.productionWithoutBaseline} of them have no stored production reading yet, so they cannot be compared; ` : ""}
            {set ? `${set.promos.length} can be used now.` : ""} The pool grows as copy is added.
          </li>
          <li>
            <strong className="text-ink">Full test = the only number that counts.</strong> The five-period time split: for each of five dates the model is refitted on
            earlier promos and scores later ones, for the chosen readers and for the production readers&apos; stored answers on the same promos. The result is how
            well the scores match real results. Differences under 0.05 are noise and shown grey.
          </li>
          <li>
            <strong className="text-ink">Cost.</strong> One full pass of a top model over all 158 full scripts is about 2M input tokens (about $30–35 at $16 per million);
            two full runs need about $70. The cap is {formatUsd(DEFAULT_CAP_USD)} per run and the monthly budget {formatUsd(page.budget)} ({formatUsd(page.spent)} used
            this month); a platform admin can raise either. The estimate below uses each model&apos;s live OpenRouter price.
          </li>
          <li>
            <strong className="text-ink">{page.combinationsTried} reader combinations tried here</strong> (and about 71 model variants before the playground, on the
            same 158 promos). The more combinations are tried, the more likely one looks better by luck: treat a single win with care.
          </li>
          </ul>
        </details>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold">New run</h2>
        {set && set.promos.length ? (
          <PlaygroundForm
            action={startPlaygroundRun}
            sizes={set.sizes}
            groupSizes={set.groupSizes}
            choices={page.choices}
            pricing={page.pricing}
            isPlatformAdmin={isAdmin}
            monthLeftUsd={page.budget - page.spent}
            disabled={disabled}
            initialModel={query.model && page.choices.some((c) => c.id === query.model) ? query.model : undefined}
          />
        ) : (
          <p className="text-sm text-muted">{disabled}</p>
        )}
        <p className="mt-3 text-xs text-muted">
          Key in use: {page.openRouterKey ? `${page.openRouterKey.label} (${page.openRouterKey.name})` : "none (OpenRouter is not set up)"}
        </p>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Leaderboard: full tests{" "}
          <span className="font-normal text-muted">(how well the scores match real results, and the difference from the production readers on the same promos)</span>{" "}
          <InfoTip label="Match with real results" text={MATCH_TIP} />
        </h2>
        <ul className="divide-y divide-line sm:hidden">
          {full.length ? (
            full.map((e) => {
              const r = e.metrics.results?.stage === "full" ? (e.metrics.results as FullResults) : null;
              return (
                <li key={e.id} className={`space-y-1 px-4 py-3 text-sm ${r?.winner ? "bg-[#ecfdf3]" : ""}`}>
                  <div className="font-medium">
                    {describeModels(e.config.models)}
                    {r?.winner ? <span className="ml-1 rounded bg-[#067647] px-1.5 py-0.5 text-xs font-semibold text-white">beats production</span> : null}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted">Final result</dt>
                    <dd className="tabular-nums font-semibold">{signed(r?.experiment.parts.final.mean)}</dd>
                    <dt className="text-muted">vs production</dt>
                    <dd className="tabular-nums"><Delta d={r?.delta.final} /></dd>
                    <dt className="text-muted">Cost per promo</dt>
                    <dd className="tabular-nums">{costPerPromo(e)}</dd>
                    <dt className="text-muted">Runs</dt>
                    <dd className="tabular-nums">{e.config.runsPerPromo} × {r ? r.n : e.config.sample.n} promos</dd>
                  </dl>
                  <div className="text-xs">{date(e.createdAt)} · <StatusCell e={e} /></div>
                </li>
              );
            })
          ) : (
            <li className="px-4 py-3 text-sm text-muted">No full tests yet.</li>
          )}
        </ul>
        <div className="hidden sm:block">
        <TableScroll>
          <table className="w-full min-w-[68rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {(
                  [
                    ["Readers"], ["Promos"], ["Match with real results", MATCH_TIP], ["vs production", VS_TIP], ["Copy score match", MATCH_TIP], ["Copy vs production", VS_TIP],
                    ["Match by reading: full · second · opening · head-to-head", MATCH_TIP], ["Same answers twice", SELF_TIP], ["Cost / promo"], ["Time per reading"], ["Date"], ["Status"],
                  ] as [string, string?][]
                ).map(([h, tip]) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                    {tip ? <> <InfoTip label={h} text={tip} /></> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {full.length ? (
                full.map((e) => {
                  const r = e.metrics.results?.stage === "full" ? (e.metrics.results as FullResults) : null;
                  const p = r?.experiment.parts;
                  return (
                    <tr key={e.id} className={r?.winner ? "bg-[#ecfdf3]" : undefined}>
                      <td className="max-w-[18rem] whitespace-normal px-3 py-2 align-top">
                        {describeModels(e.config.models)}
                        {r?.winner ? <span className="ml-1 rounded bg-[#067647] px-1.5 py-0.5 text-xs font-semibold text-white">beats production</span> : null}
                        <span className="block text-xs text-muted" title={e.hypothesis}>{e.config.runsPerPromo} run{e.config.runsPerPromo === 1 ? "" : "s"} · {r ? `per period n ${r.experiment.testSizes.join("/")}` : `${e.config.sample.n} of ${e.config.sample.pool}`}</span>
                      </td>
                      <td className={`${td} tabular-nums`}>{r ? r.n : e.config.sample.n}</td>
                      <td className={`${td} tabular-nums font-semibold`}>{signed(p?.final.mean)} <span className="text-xs font-normal text-muted">(FE {signed(p?.final.fe)}, BE {signed(p?.final.be)})</span></td>
                      <td className={`${td} tabular-nums`}><Delta d={r?.delta.final} /></td>
                      <td className={`${td} tabular-nums`}>{signed(p?.copy.mean)}</td>
                      <td className={`${td} tabular-nums`}><Delta d={r?.delta.copy} /></td>
                      <td className={`${td} tabular-nums`}>{p ? [p.full, p.second, p.opening, p.headToHead].map((x) => signed(x.mean)).join(" · ") : "—"}</td>
                      <td className={`${td} text-xs`}>{selfText(r?.selfAgreement)}</td>
                      <td className={`${td} tabular-nums`}>{costPerPromo(e)}</td>
                      <td className={`${td} tabular-nums`}>{latency(e)}</td>
                      <td className={td}>{date(e.createdAt)}</td>
                      <td className={td}><StatusCell e={e} /></td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={12} className="px-3 py-3 text-sm text-muted">No full tests yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          A run is marked &quot;beats production&quot; only when its final score is more than 0.05 better than the production readers&apos; on the same promos and it wins on
          at least 4 of the 5 periods. The production row for comparison is computed inside each run (same promos, stored answers). Cost and latency are what
          OpenRouter reported.
        </p>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Screening runs <span className="font-normal text-muted">(do the answers follow the production readers&apos; answers? No sales numbers)</span>
        </h2>
        <TableScroll>
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {(
                  [
                    ["Readers"], ["Promos"], ["Answers like production (match · same answer)", AGREE_TIP],
                    ["Judge ranks like production", "How closely the judge's ranking of each group follows the production judge's ranking (rank correlation ρ)."],
                    ["Same answers twice", SELF_TIP], ["Cost / promo"], ["Time per reading"], ["Date"], ["Status"],
                  ] as [string, string?][]
                ).map(([h, tip]) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                    {tip ? <> <InfoTip label={h} text={tip} /></> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {screening.length ? (
                screening.map((e) => {
                  const r = e.metrics.results?.stage === "screening" ? (e.metrics.results as ScreeningResults) : null;
                  return (
                    <tr key={e.id}>
                      <td className="max-w-[18rem] whitespace-normal px-3 py-2 align-top">
                        {describeModels(e.config.models)}
                        {r && e.config.models.r1 !== STORED ? (
                          <a href={`/promo-model/playground?model=${encodeURIComponent(e.config.models.r1)}`} className="mt-0.5 block text-xs font-medium text-accent">Run the full test with this reader →</a>
                        ) : null}
                      </td>
                      <td className={`${td} tabular-nums`}>{r?.n ?? e.config.sample.n}</td>
                      <td className={`${td} text-xs tabular-nums`}>
                        {r
                          ? (["r1", "r2", "opening"] as const)
                              .filter((p) => r.agreement[p])
                              .map((p) => `${p} ${signed(r.agreement[p]!.meanCorrelation)} · ${pct(r.agreement[p]!.exactMatch)}`)
                              .join("; ") || "—"
                          : "—"}
                      </td>
                      <td className={`${td} tabular-nums`}>{signed(r?.agreement.h2h?.rankAgreement)}</td>
                      <td className={`${td} text-xs`}>{selfText(r?.selfAgreement)}</td>
                      <td className={`${td} tabular-nums`}>{costPerPromo(e)}</td>
                      <td className={`${td} tabular-nums`}>{latency(e)}</td>
                      <td className={td}>{date(e.createdAt)}</td>
                      <td className={td}><StatusCell e={e} /></td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="px-3 py-3 text-sm text-muted">No screening runs yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">New models to try</h2>
          {page.watch.newModels.length ? (
            <ul className="space-y-1 text-sm">
              {page.watch.newModels.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="font-medium">{m.name}</span> <span className="text-xs text-muted">{m.id}</span>
                  </span>
                  <span className="text-xs text-muted">
                    ${(m.promptPrice * 1e6).toFixed(2)} / ${(m.completionPrice * 1e6).toFixed(2)} per million tokens in/out · {Math.round(m.contextLength / 1000)}k context ·{" "}
                    <a href={`/promo-model/playground?model=${encodeURIComponent(m.id)}`} className="font-medium text-accent">Test it</a>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">None new since the last check.</p>
          )}
          <p className="mt-2 text-xs text-muted">
            Checked weekly (job promo-model.model-watch{page.watch.checkedAt ? `, last ${page.watch.checkedAt.slice(0, 10)}` : ", not run yet"}). Nothing is tested
            automatically: click Test it, then review the cost.
          </p>
        </section>

        <section className="min-w-0 rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">Fresh holdout: promos scored after the reader was chosen</h2>
          {live && live.status === "ok" ? (
            <p className="text-sm">
              Production readers ({tracking?.production?.id ?? "current model"}): <strong>{signed(live.r)}</strong>{" "}
              <span className="text-muted">(95% range {signed(live.low)} to {signed(live.high)}, n = {live.n})</span>
            </p>
          ) : (
            <p className="text-sm">
              Production readers: <strong>not enough yet</strong> <span className="text-muted">({live?.n ?? 0} of {MIN_MEASURED} promos scored before mailing have a 30-day result)</span>
            </p>
          )}
          <p className="mt-2 text-xs text-muted">
            The time split above is the unseen test. Newly mailed promos are a second one: only the production readers score them, so a playground reader gets a
            live number only after it becomes the production reader.
          </p>
          {winners.length ? (
            <p className="mt-2 rounded-md bg-[#ecfdf3] px-3 py-2 text-xs text-ink">
              <strong>Proposal:</strong> make {describeModels(winners[0]!.config.models)} the production reader. Switching production readers is a separate, explicit,
              audited admin change (the reader model in the scoring pipeline), never done from this page. Confirm it on newly mailed promos first.
            </p>
          ) : null}
        </section>
      </div>

      {isAdmin ? (
        <form action={setPlaygroundBudget} className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-white p-4 text-sm">
          <label className="block">
            <span className="text-muted">Monthly playground budget, $ (platform admins)</span>
            <input name="monthlyBudgetUsd" inputMode="numeric" defaultValue={page.budget} className="mt-1 block w-32 rounded-md border border-line px-2 py-1.5" />
          </label>
          <button type="submit" className="rounded-md border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">Save budget</button>
          <span className="text-xs text-muted">{formatUsd(page.spent)} used this month (spent this month, plus what queued and reading runs may still spend).</span>
        </form>
      ) : null}
    </div>
  );
}
