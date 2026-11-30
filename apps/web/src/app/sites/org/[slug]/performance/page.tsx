import Link from "next/link";
import { Denied } from "@/components/ui";
import { trackAccess } from "@/features/trackrecord/context";
import { brandServices, headlineTrades, KIND_LABELS, KIND_ORDER, marketStrip, pct, signedPct, statInput, toneClass, trackedEntries, tradesFor } from "@/features/trackrecord/record/data";
import { QuickAccess } from "@/features/trackrecord/record/quick-access";
import { SourceBadge, StatsTable } from "@/features/trackrecord/record/ui";
import { computeStats, periodRange, statsByGroup, statsByPeriod, todayNY } from "../../../../../../../../modules/performance/record-stats";

export const dynamic = "force-dynamic";

function longDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export default async function TrackRecordHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const today = todayNY();
  const entries = trackedEntries(await brandServices(scope.organizationId, scope.brandId));
  const [tradesByService, strip] = await Promise.all([tradesFor(scope.organizationId, entries.map((e) => e.service.id)), marketStrip(today)]);

  const groups = KIND_ORDER.map((kind) => ({
    label: KIND_LABELS[kind]!,
    items: entries.filter((e) => e.service.kind === kind).map((e) => ({ href: `/performance/p/${e.publication.id}`, name: e.publication.name })),
  })).filter((g) => g.items.length);

  // This week across the brand: trading publications only, as the publisher reports it.
  const week = periodRange("week", today);
  const weekTrades = entries
    .filter((e) => e.service.kind !== "INVESTING")
    .flatMap((e) => headlineTrades(e.service, tradesByService.get(e.service.id) ?? []).map((t) => ({ ...statInput(t), publication: e.publication.name })))
    .filter((t) => t.closeDate && t.closeDate >= week.start && t.closeDate <= week.end);
  const weekStats = computeStats(weekTrades);
  const topWeek = [...weekTrades].filter((t) => t.returnPct != null).sort((a, b) => (b.returnPct ?? 0) - (a.returnPct ?? 0)).slice(0, 5);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-sm text-muted">{longDate(today)}</p>
        <h1 className="text-xl font-semibold sm:text-2xl">{scope.brandName} Track Record</h1>
        <p className="text-sm text-muted">Every closed trade from every publication in this brand. Pick a publication to see each trade.</p>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">
          No publication in {scope.brandName} has a track record source yet.{" "}
          {scope.canWrite ? (
            <Link href="/performance/settings" className="font-semibold text-accent">
              Assign publications to the shared Airtable or a Google Sheet
            </Link>
          ) : (
            "Ask a Track Record editor to assign one in Settings."
          )}
          . Portfolios kept by hand are in{" "}
          <Link href="/performance/portfolios" className="font-semibold text-accent">
            Portfolio Manager
          </Link>
          .
        </div>
      ) : (
        <>
          <QuickAccess groups={groups} />

          {strip ? (
            <section aria-label="Markets" className="grid rounded-xl border border-line bg-white sm:grid-cols-3">
              {strip.map((row, i) => (
                <div key={row.ticker} className={`px-4 py-3 ${i ? "border-t border-line sm:border-l sm:border-t-0" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold">{row.label}</p>
                    <p className="text-sm tabular-nums text-muted">{row.last == null ? "—" : row.last.toFixed(2)}</p>
                  </div>
                  <dl className="mt-1 grid grid-cols-3 gap-2 text-sm tabular-nums">
                    {(
                      [
                        ["Week", row.week],
                        ["MTD", row.month],
                        ["YTD", row.year],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-[11px] text-muted">{label}</dt>
                        <dd className={toneClass(value)}>{signedPct(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </section>
          ) : null}

          <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">This week across {scope.brandName}</h2>
              <p className="text-xs text-muted">Trades closed since Monday, all trading publications</p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
              {(
                [
                  ["Closed trades", String(weekStats.closed), "text-ink"],
                  ["Winners", String(weekStats.winners), "text-ink"],
                  ["Win rate", pct(weekStats.winRate), "text-ink"],
                  ["Average return", signedPct(weekStats.avgReturn), toneClass(weekStats.avgReturn)],
                ] as const
              ).map(([label, value, tone]) => (
                <div key={label} className="rounded-lg bg-canvas px-3 py-2">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className={`text-2xl font-semibold ${tone}`}>{value}</dd>
                </div>
              ))}
            </dl>
            {topWeek.length ? (
              <div className="mt-4">
                <h3 className="text-sm font-medium text-muted">Top trades this week</h3>
                <ul className="mt-1 divide-y divide-line">
                  {topWeek.map((t, i) => (
                    <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="font-medium">{t.name}</span>
                        <span className="text-muted">
                          {" "}
                          · {t.publication}
                          {t.editor ? ` · ${t.editor}` : ""}
                        </span>
                      </span>
                      <span className="tabular-nums">
                        <span className={`font-semibold ${toneClass(t.returnPct)}`}>{signedPct(t.returnPct)}</span>
                        {t.holdDays != null ? <span className="text-muted"> · {t.holdDays} days</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {groups.map((group) => (
            <section key={group.label} className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{group.label}</h2>
              {entries
                .filter((e) => KIND_LABELS[e.service.kind] === group.label)
                .map(({ publication, service }) => {
                  const trades = headlineTrades(service, tradesByService.get(service.id) ?? []).map(statInput);
                  const stats = statsByPeriod(trades, today);
                  const editors = service.byEditor ? statsByGroup(trades, (t) => t.editor, "inception", today).map((g) => g.group) : [];
                  const best = stats.week.best;
                  return (
                    <article key={service.id} className="rounded-xl border border-line bg-white">
                      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{publication.name}</h3>
                          <p className="text-sm text-muted">
                            {publication.code}
                            {editors.length ? ` · ${editors.join(" & ")}` : ""}
                          </p>
                        </div>
                        <SourceBadge source={service.source} />
                      </header>
                      <div className="px-4 py-2">
                        {trades.length ? <StatsTable stats={stats} weighted={service.weighted} compact /> : <p className="py-2 text-sm text-muted">No trades read yet. {service.lastSyncMessage ?? ""}</p>}
                      </div>
                      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
                        <p className="text-sm text-muted">
                          {best ? (
                            <>
                              This week&apos;s best trade: <span className="font-medium text-ink">{best.name}</span>{" "}
                              <span className={`font-semibold ${toneClass(best.returnPct)}`}>{signedPct(best.returnPct)}</span>
                              {best.days != null ? ` · ${best.days} days` : ""}
                            </>
                          ) : (
                            "No trades closed yet this week."
                          )}
                        </p>
                        <Link href={`/performance/p/${publication.id}`} className="inline-flex min-h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">
                          View full track record →
                        </Link>
                      </footer>
                    </article>
                  );
                })}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
