import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { trackAccess } from "@/features/trackrecord/context";
import { syncServiceNow } from "@/features/trackrecord/record/actions";
import { brandServices, formatDay, headlineTrades, KIND_LABELS, signedPct, statInput, toneClass, tradesFor, pct } from "@/features/trackrecord/record/data";
import { serviceTabs } from "@/features/trackrecord/record/sync";
import { minutesAgo, SourceBadge, StatsTable } from "@/features/trackrecord/record/ui";
import { PERIOD_LABELS, PERIODS, statsByGroup, statsByPeriod, todayNY, type PeriodKey } from "../../../../../../../../../../modules/performance/record-stats";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 300;

type Query = { period?: string; q?: string; portfolio?: string; editor?: string; result?: string; notice?: string; error?: string };

export default async function PublicationRecord({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<Query> }) {
  const { slug, publicationId } = await params;
  const query = await searchParams;
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const entry = (await brandServices(scope.organizationId, scope.brandId, { includeInactive: true })).find((e) => e.publication.id === publicationId);
  if (!entry) notFound();
  const { publication, service } = entry;
  if (!service || service.source === "NONE") {
    return (
      <div className="rounded-xl border border-line bg-white p-5 text-sm">
        <h2 className="text-lg font-semibold">{publication.name}</h2>
        <p className="mt-1 text-muted">This publication has no track record source yet.</p>
        {scope.canWrite ? (
          <Link href={`/performance/settings/${publication.id}`} className="mt-3 inline-flex font-semibold text-accent">
            Set it up in Settings →
          </Link>
        ) : null}
      </div>
    );
  }

  const today = todayNY();
  const period: PeriodKey = PERIODS.includes(query.period as PeriodKey) ? (query.period as PeriodKey) : "year";
  const all = (await tradesFor(scope.organizationId, [service.id])).get(service.id) ?? [];
  const headline = headlineTrades(service, all);
  const stats = statsByPeriod(headline.map(statInput), today);
  const separate = serviceTabs(service).filter((t) => !t.inHeadline);
  const byEditor = service.byEditor ? statsByGroup(headline.map(statInput), (t) => t.editor, period, today) : [];
  const byPortfolio = statsByGroup(headline.map(statInput), (t) => t.portfolio, period, today);
  const showBench = all.some((t) => t.benchReturnPct != null);

  const open = all.filter((t) => t.status === "OPEN").sort((a, b) => b.openDate.getTime() - a.openDate.getTime());
  const portfolios = [...new Set(all.map((t) => t.portfolio).filter(Boolean))].sort();
  const editors = [...new Set(all.map((t) => t.editor ?? "").filter(Boolean))].sort();
  const q = (query.q ?? "").trim().toUpperCase();
  const closed = all
    .filter((t) => t.status === "CLOSED")
    .filter((t) => !q || t.symbol.includes(q) || t.underlying.includes(q) || t.name.toUpperCase().includes(q))
    .filter((t) => !query.portfolio || t.portfolio === query.portfolio)
    .filter((t) => !query.editor || t.editor === query.editor)
    .filter((t) => (query.result === "win" ? (t.returnPct ?? 0) > 0 : query.result === "loss" ? (t.returnPct ?? 0) <= 0 : true));
  const exportParams = new URLSearchParams(Object.entries({ q: query.q, portfolio: query.portfolio, editor: query.editor, result: query.result }).filter(([, v]) => v) as [string, string][]);

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <Link href="/performance" className="text-sm font-semibold text-accent">
        ← All publications
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{publication.name}</h1>
          <p className="text-sm text-muted">
            {[publication.code, KIND_LABELS[service.kind], service.weighted ? "Weighted average" : null, editors.length && service.byEditor ? editors.join(" & ") : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge source={service.source} />
          <span className="text-xs text-muted">{service.lastSyncAt ? `synced ${minutesAgo(service.lastSyncAt)}` : "never synced"}</span>
          <a href={`/performance/p/${publication.id}/export${exportParams.size ? `?${exportParams}` : ""}`} className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">
            Export CSV
          </a>
          <Link href={`/wiki/publications/${publication.slug ?? publication.id}`} className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">
            Wiki page
          </Link>
          {scope.canWrite ? (
            <form action={syncServiceNow}>
              <input type="hidden" name="publicationId" value={publication.id} />
              <input type="hidden" name="back" value={`/performance/p/${publication.id}`} />
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">Sync now</button>
            </form>
          ) : null}
        </div>
      </div>
      {service.lastSyncOk === false ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">Last sync failed: {service.lastSyncMessage}</p> : null}

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Performance summary</h2>
        {separate.length ? <p className="mt-1 text-xs text-muted">Totals leave out {separate.map((t) => t.portfolio).join(", ")}, tracked separately below.</p> : null}
        <div className="mt-2">
          <StatsTable stats={stats} weighted={service.weighted} showBench={showBench} />
        </div>
      </section>

      {separate.map((tab) => {
        const own = all.filter((t) => t.tab === tab.tab).map(statInput);
        return (
          <section key={tab.tab} className="rounded-xl border border-line bg-white p-4 sm:p-5">
            <h2 className="text-lg font-semibold">{tab.portfolio}</h2>
            <p className="text-xs text-muted">Tracked separately, not in the totals above.</p>
            <div className="mt-2">
              <StatsTable stats={statsByPeriod(own, today)} weighted={service.weighted} />
            </div>
          </section>
        );
      })}

      {byEditor.length > 1 || byPortfolio.length > 1 ? (
        <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Breakdown</h2>
            <form className="flex items-center gap-2 text-sm">
              <label htmlFor="period" className="text-muted">
                Period
              </label>
              <select id="period" name="period" defaultValue={period} className="pc-control">
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {PERIOD_LABELS[p]}
                  </option>
                ))}
              </select>
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 font-semibold">Show</button>
            </form>
          </div>
          <TableScroll>
            <table className="mt-2 w-full min-w-[620px] text-sm tabular-nums">
              <tbody>
                {(
                  [
                    ["By editor", byEditor.length > 1 ? byEditor : []],
                    ["By portfolio", byPortfolio.length > 1 ? byPortfolio : []],
                  ] as const
                )
                  .filter(([, rows]) => rows.length)
                  .flatMap(([title, rows]) => [
                    <tr key={title} className="border-b border-line text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">{title}</th>
                      <th className="px-3 py-2 text-right font-medium">Closed</th>
                      <th className="px-3 py-2 text-right font-medium">Win rate</th>
                      <th className="px-3 py-2 text-right font-medium">{service.weighted ? "Weighted avg." : "Avg. return"}</th>
                      <th className="px-3 py-2 text-right font-medium">Avg. days</th>
                      <th className="px-3 py-2 text-left font-medium">Best trade</th>
                    </tr>,
                    ...rows.map((r) => (
                      <tr key={`${title}-${r.group}`} className="border-b border-line/70">
                        <th scope="row" className="py-2 pr-3 text-left font-medium">
                          {r.group}
                        </th>
                        <td className="px-3 py-2 text-right">{r.stats.closed}</td>
                        <td className="px-3 py-2 text-right">{pct(r.stats.winRate)}</td>
                        <td className={`px-3 py-2 text-right font-semibold ${toneClass(service.weighted ? r.stats.weightedAvgReturn : r.stats.avgReturn)}`}>{signedPct(service.weighted ? r.stats.weightedAvgReturn : r.stats.avgReturn)}</td>
                        <td className="px-3 py-2 text-right">{r.stats.avgDaysHeld == null ? "—" : Math.round(r.stats.avgDaysHeld)}</td>
                        <td className="px-3 py-2">{r.stats.best ? `${r.stats.best.name} ${signedPct(r.stats.best.returnPct)}` : "—"}</td>
                      </tr>
                    )),
                  ])}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}

      {open.length ? (
        <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Open positions · {open.length}</h2>
          <TableScroll>
            <table className="mt-2 w-full min-w-[560px] text-sm tabular-nums">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2 pr-3 font-medium">Position</th>
                  <th className="px-3 py-2 font-medium">Opened</th>
                  <th className="px-3 py-2 text-right font-medium">Entry</th>
                  <th className="px-3 py-2 text-right font-medium">Weight</th>
                </tr>
              </thead>
              <tbody>
                {open.slice(0, PAGE_SIZE).map((t) => (
                  <tr key={t.id} className="border-b border-line/70">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{t.name}</span>
                      <span className="block text-xs text-muted">{[t.portfolio, t.editor].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="px-3 py-2">{formatDay(t.openDate)}</td>
                    <td className="px-3 py-2 text-right">{t.entryPrice == null ? "—" : `$${t.entryPrice.toFixed(2)}`}</td>
                    <td className="px-3 py-2 text-right">{t.weight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Closed trades · {closed.length}</h2>
        <form className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <label className="text-xs text-muted">
            Ticker
            <input name="q" defaultValue={query.q ?? ""} placeholder="e.g. NVDA" className="pc-control mt-1 w-full" />
          </label>
          <label className="text-xs text-muted">
            Portfolio
            <select name="portfolio" defaultValue={query.portfolio ?? ""} className="pc-control mt-1 w-full">
              <option value="">All</option>
              {portfolios.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted">
            Editor
            <select name="editor" defaultValue={query.editor ?? ""} className="pc-control mt-1 w-full">
              <option value="">All</option>
              {editors.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted">
            Result
            <select name="result" defaultValue={query.result ?? ""} className="pc-control mt-1 w-full">
              <option value="">All</option>
              <option value="win">Winners</option>
              <option value="loss">Not winners</option>
            </select>
          </label>
          <div className="flex items-end">
            <button className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-white">Filter</button>
          </div>
        </form>
        <TableScroll>
          <table className="mt-3 w-full min-w-[720px] text-sm tabular-nums">
            <thead>
              <tr className="border-b border-line bg-canvas text-left text-xs text-muted">
                <th className="px-3 py-2 font-medium">Trade</th>
                <th className="px-3 py-2 font-medium">Opened</th>
                <th className="px-3 py-2 font-medium">Closed</th>
                <th className="px-3 py-2 text-right font-medium">Days</th>
                <th className="px-3 py-2 text-right font-medium">Entry → Exit</th>
                <th className="px-3 py-2 text-right font-medium">Return</th>
                {showBench ? <th className="px-3 py-2 text-right font-medium">S&amp;P same days</th> : null}
              </tr>
            </thead>
            <tbody>
              {closed.slice(0, PAGE_SIZE).map((t) => (
                <tr key={t.id} className="border-b border-line/70">
                  <td className="px-3 py-2">
                    <span className="font-medium [overflow-wrap:anywhere]">{t.name}</span>
                    <span className="block text-xs text-muted">{[t.portfolio, t.editor].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="px-3 py-2">{formatDay(t.openDate)}</td>
                  <td className="px-3 py-2">{formatDay(t.closeDate)}</td>
                  <td className="px-3 py-2 text-right">{t.holdDays ?? "—"}</td>
                  <td className="px-3 py-2 text-right">{t.entryPrice == null ? "—" : `$${t.entryPrice.toFixed(2)}`} → {t.exitPrice == null ? "—" : `$${t.exitPrice.toFixed(2)}`}</td>
                  <td className={`px-3 py-2 text-right font-semibold ${toneClass(t.returnPct)}`}>
                    {signedPct(t.returnPct)}
                    {service.premiumCapture && t.premiumCapture != null ? <span className="block text-xs font-normal text-muted">premium {pct(t.premiumCapture)}</span> : null}
                  </td>
                  {showBench ? <td className="px-3 py-2 text-right text-muted">{signedPct(t.benchReturnPct)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        {closed.length > PAGE_SIZE ? <p className="mt-2 text-xs text-muted">Showing the latest {PAGE_SIZE}. Filter, or export the CSV for all {closed.length}.</p> : null}
      </section>
    </div>
  );
}
