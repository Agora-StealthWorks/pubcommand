import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { ModelOverview } from "@/features/promo-model/overview/model-overview";
import { InfoTip } from "@/features/promo-model/ui/info-tip";
import { loadPastResults, loadTracking } from "@/features/promo-model/run-brain";
import { MIN_MEASURED, type Alarm, type Correlation, type Miss } from "@/features/promo-model/tracking";
import { PAST_MIN, PAST_SMALL, type PastGroup } from "@/features/promo-model/past-results";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2";
const signed = (r: number) => `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`;
const pct = (value: number) => `${Math.round(value * 100)}`;
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function Card({ title, n, children }: { title: string; n?: number; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-white p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {n !== undefined ? <span className="text-xs tabular-nums text-muted">n = {n}</span> : null}
      </div>
      {children}
    </section>
  );
}

function CorrelationValue({ c, min = MIN_MEASURED, small }: { c: Correlation; min?: number; small?: number }) {
  if (c.status !== "ok") return <span className="text-muted">Not enough yet ({c.n} of {min})</span>;
  return (
    <span className="tabular-nums">
      <span className="font-semibold">{signed(c.r)}</span> <span className="text-muted">({signed(c.low)} to {signed(c.high)})</span>
      {small && c.n < small ? <span className="ml-1 text-xs text-[#b54708]">small sample, n={c.n}</span> : null}
    </span>
  );
}

const ALARM_STYLE: Record<Alarm["state"], { mark: string; className: string }> = {
  ok: { mark: "✓", className: "text-[#067647]" },
  alarm: { mark: "!", className: "font-semibold text-[#912018]" },
  not_enough: { mark: "–", className: "text-muted" },
  not_checked: { mark: "–", className: "text-muted" },
};

function MissTable({ rows }: { rows: Miss[] }) {
  if (!rows.length) return <p className="px-3 py-2 text-sm text-muted">None yet.</p>;
  return (
    <TableScroll>
      <table className="w-full min-w-[30rem] border-collapse text-sm">
        <thead className="border-b border-line bg-canvas">
          <tr>
            <th scope="col" className={th}>Creative code</th>
            <th scope="col" className={th}>Product</th>
            <th scope="col" className={th}>Bucket</th>
            <th scope="col" className={th}>Predicted</th>
            <th scope="col" className={`${th} text-right`}>Result rank</th>
            <th scope="col" className={`${th} text-right`}>Gap</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((miss) => (
            <tr key={miss.predictionId}>
              <td className={`${td} font-medium`}>{miss.creativeCode ?? "—"}</td>
              <td className={td}>{miss.product}</td>
              <td className={td}>{miss.bucket === "back_end" ? "Back-end" : "Front-end"}</td>
              <td className={`${td} capitalize`}>{miss.band} · {pct(miss.predicted)}th</td>
              <td className={`${td} text-right tabular-nums`}>{pct(miss.pullRank)}th</td>
              <td className={`${td} text-right tabular-nums`}>{miss.gap > 0 ? "+" : "−"}{pct(Math.abs(miss.gap))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function PastRow({ version, label, g, strong }: { version: string; label: string; g: PastGroup; strong?: boolean }) {
  return (
    <tr>
      <td className={`${td} ${strong ? "font-medium" : ""}`}>
        {version} <span className="font-normal text-muted">· {label}</span>
      </td>
      <td className={`${td} text-right tabular-nums`}>{g.n}</td>
      <td className={td}><CorrelationValue c={g.all} min={PAST_MIN} small={PAST_SMALL} /></td>
      <td className={td}><CorrelationValue c={g.frontEnd} min={PAST_MIN} small={PAST_SMALL} /></td>
      <td className={td}><CorrelationValue c={g.backEnd} min={PAST_MIN} small={PAST_SMALL} /></td>
      <td className={td}><CorrelationValue c={g.copyOnly} min={PAST_MIN} small={PAST_SMALL} /></td>
    </tr>
  );
}

export default async function PromoModelTrackingPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  // Checked here too: a layout's check does not cover a page rendered on its own.
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const query = await searchParams;
  const [{ report, production, lastBrainUpdate }, past] = await Promise.all([loadTracking(), loadPastResults()]);
  const pastMain = past[0] ?? null;
  const { rolling, parts, coverage } = report;
  const maxBand = Math.max(0.01, ...report.bands.map((band) => band.avgPullRank ?? 0));

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <ModelOverview live={{ ...rolling.all, minimum: MIN_MEASURED }} />
      <p className="text-sm text-muted">
        {production ? `Production model ${production.id}` : "No production model promoted yet"} · predictions frozen before mailing · results at 30 days · {monthLabel(report.month)} report
        {lastBrainUpdate ? ` · Brain notes updated ${lastBrainUpdate.toISOString().slice(0, 10)}` : ""}
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Match with real results, latest 50 measured" n={rolling.all.n}>
          {rolling.all.status === "ok" ? (
            <div className="text-3xl font-semibold tabular-nums tracking-tight">{signed(rolling.all.r)}</div>
          ) : (
            <div className="text-xl font-semibold tracking-tight">Not enough yet</div>
          )}
          <p className="mt-1 text-sm text-muted">
            {rolling.all.status === "ok"
              ? `95% range ${signed(rolling.all.low)} to ${signed(rolling.all.high)}. How well the predicted order matches the 30-day results (+1 same order, 0 a coin toss).`
              : `${rolling.all.n} of ${MIN_MEASURED} promos measured. The first honest number comes at ${MIN_MEASURED}.`}
          </p>
          <dl className="mt-3 space-y-1 text-sm">
            {[
              ["Front-end", rolling.frontEnd],
              ["Back-end", rolling.backEnd],
              ["Within product", report.withinProduct],
            ].map(([label, c]) => (
              <div key={label as string} className="flex justify-between gap-2">
                <dt className="text-muted">{label as string}</dt>
                <dd><CorrelationValue c={c as Correlation} /></dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title="Average result rank by predicted band" n={report.bands.reduce((sum, band) => sum + band.n, 0)}>
          <div className="flex h-36 items-end gap-3">
            {report.bands.map((band) => (
              <div key={band.band} className="flex flex-1 flex-col items-center justify-end gap-1">
                <span className="text-sm font-semibold tabular-nums">{band.avgPullRank === null ? "—" : band.avgPullRank.toFixed(2)}</span>
                <div className="w-full rounded-t-md bg-[#c7d2fe]" style={{ height: `${Math.round(((band.avgPullRank ?? 0) / maxBand) * 96)}px` }} />
                <span className="text-xs capitalize text-muted">{band.band} ({band.n})</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">High should sit clearly above Low. Result rank runs from 0 (worst) to 1 (best) within front-end or back-end.</p>
        </Card>

        <Card title={`Coverage, ${monthLabel(report.month)}`}>
          <dl className="space-y-1 text-sm">
            {[
              ["Promos first mailed", coverage.mailed ?? "—"],
              ["Scored before mailing", coverage.scoredBefore],
              ["Scored late", `${coverage.scoredLate}${coverage.lateShare === null ? "" : ` (${pct(coverage.lateShare)}%)`}`],
              ["With 30-day results", `${coverage.withResults} (${coverage.measuredThisMonth} this month)`],
              ["Re-runs (reported apart)", coverage.reruns],
              ["Backtests this month (not tracked)", coverage.backtests],
            ].map(([label, value]) => (
              <div key={label as string} className="flex justify-between gap-2">
                <dt className="text-muted">{label}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          By model version <span className="font-normal text-muted">(each prediction counts for the version that made it)</span>
        </h2>
        <TableScroll>
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                <th scope="col" className={th}>Version</th>
                <th scope="col" className={th}>Live, latest 50</th>
                <th scope="col" className={th}>Front-end</th>
                <th scope="col" className={th}>Back-end</th>
                <th scope="col" className={th}>Backtest baseline</th>
                <th scope="col" className={`${th} text-right`}>Measured</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.byVersion.map((v) => (
                <tr key={v.version}>
                  <td className={`${td} font-medium`}>
                    {v.version} <span className="font-normal text-muted">{v.status === "production" ? "· new scoring" : v.status === "retired" ? "· frozen" : v.status ? `· ${v.status}` : ""}</span>
                  </td>
                  <td className={td}><CorrelationValue c={v.rolling.all} /></td>
                  <td className={td}><CorrelationValue c={v.rolling.frontEnd} /></td>
                  <td className={td}><CorrelationValue c={v.rolling.backEnd} /></td>
                  <td className={`${td} tabular-nums`}>
                    {v.baseline ? (
                      <>
                        <span className="font-semibold">{signed(v.baseline.final)}</span>
                        <span className="text-muted">
                          {" "}· FE {v.baseline.frontEnd === null ? "—" : signed(v.baseline.frontEnd)} · BE {v.baseline.backEnd === null ? "—" : signed(v.baseline.backEnd)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{v.measured} of {v.predictions}</td>
                </tr>
              ))}
              {report.byVersion.length ? null : (
                <tr>
                  <td colSpan={6} className="px-3 py-2 text-sm text-muted">No predictions yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          Baseline: the version&apos;s own five-period test (how well its scores matched real results, averaged over five dates).{" "}
          <InfoTip label="Baseline" text="Technically: the Spearman rank correlation with the result rank, the mean over five cut dates of the time-split backtest." /> A live
          number well below its baseline after 50 promos is worth a look.
        </p>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Promo Backtest Data <span className="font-normal text-muted">(promos scored after they mailed, compared with their real 30-day results)</span>
        </h2>
        <TableScroll>
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                <th scope="col" className={th}>Version</th>
                <th scope="col" className={`${th} text-right`}>Promos</th>
                <th scope="col" className={th}>Match with real results</th>
                <th scope="col" className={th}>Front-end</th>
                <th scope="col" className={th}>Back-end</th>
                <th scope="col" className={th}>Copy score alone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {past.flatMap((v) => [
                <PastRow key={`${v.version}-new`} version={v.version} label="not used to build the model" g={v.notTrained} strong />,
                <PastRow key={`${v.version}-trained`} version={v.version} label="used to build the model" g={v.trained} />,
              ])}
              {past.length ? null : (
                <tr>
                  <td colSpan={6} className="px-3 py-2 text-sm text-muted">No promo scored after it ran has a 30-day result yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
        {pastMain && pastMain.notTrained.n ? (
          <div className="space-y-1 border-t border-line px-4 py-2 text-xs text-muted">
            <p>
              {pastMain.version}, not used to build the model · average result rank by predicted grade band:{" "}
              {pastMain.notTrained.bands.map((band) => `${band.band} ${band.avgPullRank === null ? "—" : band.avgPullRank.toFixed(2)} (${band.n})`).join(" · ")}
            </p>
            <p>Where they came from: {pastMain.notTrained.sources.map((s) => `${s.label} ${s.n}`).join(" · ")}</p>
          </div>
        ) : null}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          The readers never see results, so these scores are still blind. Trust the <span className="font-medium text-ink">not used to build the model</span> row: the model has
          never seen those promos (nor the same copy under another code). The <span className="font-medium">used to build the model</span> row flatters it, because the model
          learned from those exact promos. A number from fewer than {PAST_SMALL} promos is marked a small sample: read the range.{" "}
          <InfoTip
            label="Promo Backtest Data"
            text="Spearman rank correlation between the predicted percentile and the code's frozen 30-day result rank, within front-end or back-end, with a bootstrap 95% range. One scoring per code per version (the latest); re-runs are left out. Copy score alone skips the product average, which can include results of promos mailed later. These promos never count toward the live tracking or the alarms above."
          />
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Alarms">
          <ul className="space-y-2 text-sm">
            {report.alarms.map((alarm) => (
              <li key={alarm.id} className="flex gap-2">
                <span aria-hidden="true" className={`w-4 shrink-0 text-center ${ALARM_STYLE[alarm.state].className}`}>{ALARM_STYLE[alarm.state].mark}</span>
                <span>
                  <span className={ALARM_STYLE[alarm.state].className}>{alarm.label}</span>
                  <span className="text-muted"> · {alarm.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Each part on its own" n={parts.copy.n}>
          <dl className="space-y-1 text-sm">
            {[
              ["Copy score", parts.copy],
              ["Product average", parts.productAvg],
              ["Head-to-head", parts.h2h],
              ["Copy + product average", parts.copyPlusProduct],
            ].map(([label, c]) => (
              <div key={label as string} className="flex justify-between gap-2">
                <dt className="text-muted">{label as string}</dt>
                <dd><CorrelationValue c={c as Correlation} /></dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted">Shows which part carries the result. If copy adds nothing over product average for two months running, an alarm is raised.</p>
        </Card>
      </div>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Biggest misses <span className="font-normal text-muted">({report.misses.from === "month" ? "measured this month" : "latest 50 measured"})</span>
        </h2>
        <div className="grid gap-0 lg:grid-cols-2 lg:divide-x lg:divide-line">
          <div className="min-w-0">
            <p className="px-3 pt-3 text-xs font-semibold text-muted">Did better than predicted</p>
            <MissTable rows={report.misses.above} />
          </div>
          <div className="min-w-0">
            <p className="px-3 pt-3 text-xs font-semibold text-muted">Did worse than predicted</p>
            <MissTable rows={report.misses.below} />
          </div>
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">Late predictions (scored after the first sale) and re-runs are never judged. Review misses by hand: they are where new questions come from.</p>
      </section>
    </div>
  );
}
