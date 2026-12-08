import { TableScroll } from "@/components/table-scroll";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { formatDuration, isAdZoneUrl, type TrafficTable } from "../../../../../modules/miniblog/engagement";
import { LINK_KIND_LABEL, byKind, formatPct, type PostStats } from "../../../../../modules/miniblog/stats";
import { Section } from "./fields";

const num = (value: number) => value.toLocaleString("en-US");

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white px-3 py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-lg font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-[11px] text-muted">{hint}</dd> : null}
    </div>
  );
}

/** What was clicked in a post: every link, the button, custom ads and ad zones, most clicked first. */
export function LinkClicksTable({ stats }: { stats: PostStats }) {
  if (!stats.links.length) return <p className="text-sm text-muted">No links yet. Links are picked up when you save the post; ad zones appear after their first click.</p>;
  return (
    <TableScroll>
      <table className="w-full min-w-[560px] text-sm">
        <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
          <tr>
            <th className="w-20 py-2 pr-3">Type</th>
            <th className="py-2 pr-3">What was clicked</th>
            <th className="w-16 py-2 text-right">Clicks</th>
            <th className="w-16 py-2 text-right">Unique</th>
            <th className="w-16 py-2 text-right">CTR</th>
          </tr>
        </thead>
        <tbody>
          {stats.links.map((link) => {
            const zone = isAdZoneUrl(link.url);
            return (
              <tr key={link.id} className="border-b border-line last:border-0">
                <td className="py-2 pr-3">
                  <Badge tone={link.kind === "ad" ? "accent" : link.kind === "cta" ? "ok" : "neutral"}>{LINK_KIND_LABEL[link.kind]}</Badge>
                </td>
                <td className="max-w-[380px] py-2 pr-3">
                  <span className="block truncate font-semibold">{link.label || link.url}</span>
                  <span className="block truncate font-mono text-xs text-muted">{zone ? "Clicks inside the ad network's zone (the network owns the destination)" : link.url}</span>
                </td>
                <td className="py-2 text-right tabular-nums">{num(link.clicks)}</td>
                <td className="py-2 text-right tabular-nums">{num(link.unique)}</td>
                <td className="py-2 text-right tabular-nums">{formatPct(link.ctr)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

function TrafficCard({ table }: { table: TrafficTable }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white p-3">
      <p className="mb-2 font-mono text-xs font-semibold">{table.label}</p>
      <TableScroll>
        <table className="w-full min-w-[360px] text-sm">
          <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1.5 pr-2">Value</th>
              <th className="w-14 py-1.5 text-right">Views</th>
              <th className="w-14 py-1.5 text-right">Unique</th>
              <th className="w-14 py-1.5 text-right">Clicks</th>
              <th className="w-14 py-1.5 text-right">CTR</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.value} className="border-b border-line last:border-0">
                <td className={`max-w-[200px] truncate py-1.5 pr-2 ${row.value === "(none)" ? "text-muted" : "font-semibold"}`} title={row.value}>
                  {row.value}
                </td>
                <td className="py-1.5 text-right tabular-nums">{num(row.views)}</td>
                <td className="py-1.5 text-right tabular-nums">{num(row.uniqueViews)}</td>
                <td className="py-1.5 text-right tabular-nums">{num(row.clicks)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatPct(row.ctr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}

/**
 * The full stats of one post: views, unique views, clicks, CTR, time on page,
 * read-to-end, what was clicked (links, button, custom ads, ad zones) and where
 * readers came from (each tracked URL parameter, referrer, device).
 */
export function PostStatsPanel({ stats, traffic, trackedParams, canSeeFunnelsSettings }: { stats: PostStats; traffic: TrafficTable[]; trackedParams: string[]; canSeeFunnelsSettings: boolean }) {
  const kinds = byKind(stats.links);
  return (
    <Section title="Stats" description="Views and time on page come from a first-party tracker; links go through a counting redirect. Unique = distinct visitors. Bots, link scanners and data-center clicks are left out; previews never count.">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Views" value={num(stats.views)} />
        <Tile label="Unique views" value={num(stats.uniqueViews)} />
        <Tile label="Avg time on page" value={formatDuration(stats.avgActiveMs)} hint={stats.timedViews ? `from ${num(stats.timedViews)} measured view${stats.timedViews === 1 ? "" : "s"}` : "measured from now on"} />
        <Tile label="Read to the end" value={formatPct(stats.readToEnd)} hint="scrolled 90% or more" />
        <Tile label="Clicks" value={num(stats.clicks)} />
        <Tile label="Unique clickers" value={num(stats.uniqueClickers)} />
        <Tile label="CTR" value={formatPct(stats.ctr)} hint="unique clickers ÷ unique views" />
        <Tile label="Ad clicks" value={num(kinds.ad.clicks)} hint={`${num(kinds.ad.unique)} unique`} />
      </dl>
      <p className="text-xs text-muted">{(["ad", "cta", "content"] as const).map((kind) => `${LINK_KIND_LABEL[kind]}: ${num(kinds[kind].clicks)} clicks (${num(kinds[kind].unique)} unique)`).join(" · ")}</p>

      <h3 className="pt-2 text-sm font-semibold">What was clicked</h3>
      <LinkClicksTable stats={stats} />
      {stats.flagged ? <p className="text-xs text-muted">{num(stats.flagged)} automated click{stats.flagged === 1 ? "" : "s"} (bots, link scanners, cloud servers) not counted.</p> : null}

      <h3 className="pt-2 text-sm font-semibold">Where readers came from</h3>
      <p className="text-xs text-muted">
        Tracked URL parameters: <span className="font-mono">{trackedParams.length ? trackedParams.join(", ") : "none"}</span>. Add <span className="font-mono">?utm_source=…&amp;utm_campaign=…</span> (or any custom parameter on the list) to the links you send out. A
        reader keeps the values they arrived with, so their clicks count for the same campaign. The list is shared with Funnels
        {canSeeFunnelsSettings ? (
          <>
            {" "}
            (
            <Link href="/funnels/settings" className="font-semibold text-accent underline">
              Funnels → Settings
            </Link>
            )
          </>
        ) : null}
        .
      </p>
      {traffic.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {traffic.map((table) => (
            <TrafficCard key={table.dimension} table={table} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">No campaign, referrer or device data yet. It is collected for views from now on.</p>
      )}
    </Section>
  );
}
