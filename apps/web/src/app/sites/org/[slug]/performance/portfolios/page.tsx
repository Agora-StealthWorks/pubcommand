import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { createPortfolio } from "@/features/trackrecord/actions";
import { trackAccess } from "@/features/trackrecord/context";
import { liveSourceOptions } from "@/features/trackrecord/live";
import { addAllLivePortfolios, createLivePortfolio } from "@/features/trackrecord/live-actions";
import { marketConnected } from "@/features/trackrecord/prices";
import { portfolioSummaries } from "@/features/trackrecord/server";
import { GainText, KindBadge, MarketBanner } from "@/features/trackrecord/ui";
import { formatPct } from "../../../../../../../../../modules/performance/gain";

export default async function TrackRecordHome({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const [summaries, sources] = await Promise.all([portfolioSummaries(scope), liveSourceOptions(scope.organizationId, scope.brandId)]);
  const sourceOf = new Map(sources.map((s) => [s.serviceId, s]));
  // One row per source portfolio not added yet; a publication without named portfolios is one "all of it" row.
  const notAdded = sources
    .filter((s) => !s.wholeLinkedPortfolioId)
    .flatMap((s) =>
      s.portfolios.length
        ? s.portfolios.filter((p) => !p.linkedPortfolioId).map((p) => ({ source: s, name: p.name, trades: p.trades }))
        : s.trades
          ? [{ source: s, name: "", trades: s.trades }]
          : [],
    );
  const staleCount = summaries.reduce((sum, s) => sum + s.staleCount, 0);

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <MarketBanner connected={marketConnected()} staleCount={staleCount} />
      {summaries.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">
          No portfolios yet for {scope.brandName}. Add a Live portfolio from Track Record below, create a Private one, or{" "}
          <Link href="/performance/import" className="font-semibold text-accent">import a CSV</Link> of recommendations.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {summaries.map(({ portfolio, stats, staleCount: stale }) => {
            const live = portfolio.kind === "LIVE" ? (portfolio.serviceId ? sourceOf.get(portfolio.serviceId) : undefined) : undefined;
            return (
            <Link key={portfolio.id} href={`/performance/${portfolio.id}`} className="block min-w-0 rounded-xl border border-line bg-white p-4 hover:border-accent">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">{portfolio.name}</h2>
                  <p className="truncate text-xs text-muted">
                    {portfolio.kind === "LIVE" ? (live ? `${live.publicationName}${portfolio.sourcePortfolio ? ` · ${portfolio.sourcePortfolio}` : ""}` : "Publication no longer tracked") : portfolio.publication || "No publication set"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  <KindBadge kind={portfolio.kind} source={live?.sourceLabel} />
                  {portfolio.publicEnabled ? <Badge tone="accent">Public</Badge> : null}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted">Open</dt>
                  <dd className="font-semibold tabular-nums">{stats.open}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Closed</dt>
                  <dd className="font-semibold tabular-nums">{stats.closed}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Win rate</dt>
                  <dd className="font-semibold tabular-nums">{stats.winRate == null ? "—" : `${Math.round(stats.winRate * 100)}%`}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Avg closed</dt>
                  <dd>
                    <GainText pct={stats.avgGain} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Avg open</dt>
                  <dd>
                    <GainText pct={stats.avgOpenGain} />
                    {stale ? <span className="text-[#b54708]">*</span> : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Best</dt>
                  <dd className="truncate text-xs">
                    {stats.best ? (
                      <>
                        {stats.best.symbol} {formatPct(stats.best.gainPct, 0)}
                      </>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
              </dl>
            </Link>
            );
          })}
        </div>
      )}
      {scope.canWrite && notAdded.length ? (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Existing Track Record portfolios</h2>
              <p className="text-sm text-muted">Portfolios in your publications&apos; Track Record that are not here yet. Each one is added as a Live portfolio.</p>
            </div>
            <form action={addAllLivePortfolios}>
              <Button type="submit">Add all {notAdded.length}</Button>
            </form>
          </div>
          <ul className="divide-y divide-line text-sm">
            {notAdded.map(({ source, name, trades }) => (
              <li key={`${source.serviceId}|${name}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{source.publicationName}</span>
                  {name ? ` · ${name}` : ""}{" "}
                  <span className="text-muted">
                    ({trades} trades, {source.sourceLabel})
                  </span>
                </span>
                <form action={createLivePortfolio}>
                  <input type="hidden" name="source" value={`${source.serviceId}|${name}`} />
                  <Button type="submit" variant="secondary" size="sm">
                    Add
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {scope.canWrite ? (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4">
          <div>
            <h2 className="text-base font-semibold">New portfolio</h2>
            <p className="text-sm text-muted">Both kinds work the same way: gains from real prices, stats, a public link and an embeddable widget.</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <form action={createLivePortfolio} className="space-y-2 rounded-lg border border-line p-3">
              <p className="text-sm">
                <KindBadge kind="LIVE" /> <span className="font-semibold">Live portfolio</span>
              </p>
              <p className="text-xs text-muted">Follows a publication&apos;s Track Record and refreshes every hour.</p>
              {sources.length ? (
                <>
                  <Label htmlFor="live-source">Publication and portfolio</Label>
                  <select id="live-source" name="source" required className="pc-control w-full" defaultValue="">
                    <option value="" disabled>
                      Pick one…
                    </option>
                    {sources.map((s) => (
                      <optgroup key={s.serviceId} label={`${s.publicationName} (${s.sourceLabel})`}>
                        <option value={`${s.serviceId}|`} disabled={!!s.wholeLinkedPortfolioId}>
                          All of {s.publicationName} ({s.trades} trades){s.wholeLinkedPortfolioId ? " · added" : ""}
                        </option>
                        {s.portfolios.map((p) => (
                          <option key={p.name} value={`${s.serviceId}|${p.name}`} disabled={!!p.linkedPortfolioId || !!s.wholeLinkedPortfolioId}>
                            {p.name} ({p.trades} trades){p.linkedPortfolioId ? " · added" : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <Label htmlFor="live-name">Name (optional)</Label>
                  <Input id="live-name" name="name" maxLength={120} placeholder="Leave blank to use the Track Record name" />
                  <Button type="submit">Add Live portfolio</Button>
                </>
              ) : (
                <p className="text-sm text-muted">
                  No publication is tracked yet. Pick each publication&apos;s source in <Link href="/performance/settings" className="font-semibold text-accent">Track Record → Settings</Link>.
                </p>
              )}
            </form>
            <form action={createPortfolio} className="space-y-2 rounded-lg border border-line p-3">
              <p className="text-sm">
                <KindBadge kind="PRIVATE" /> <span className="font-semibold">Private portfolio</span>
              </p>
              <p className="text-xs text-muted">Kept only in PubCommand. Add recommendations by hand or import a CSV.</p>
              <Label htmlFor="portfolio-name">Name</Label>
              <Input id="portfolio-name" name="name" required maxLength={120} placeholder="Portfolio name" />
              <Label htmlFor="portfolio-publication">Publication</Label>
              <Input id="portfolio-publication" name="publication" maxLength={120} placeholder="Newsletter or service" />
              <Button type="submit">Create Private portfolio</Button>
            </form>
          </div>
        </section>
      ) : null}
    </div>
  );
}

