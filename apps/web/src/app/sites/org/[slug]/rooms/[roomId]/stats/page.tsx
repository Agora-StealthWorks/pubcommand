import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, roomsZone } from "@/features/rooms/server";
import { resetRoomStatsAction, undoRoomStatsResetAction } from "@/features/rooms/stats-actions";
import { mayResetRoomStats } from "@/features/rooms/stats-admin";
import { StatsTimeline } from "@/features/rooms/stats-chart";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { formatZoned, zoneLabel } from "../../../../../../../../../../modules/miniblog/time";
import { CTA_KIND_LABELS, fillJoinHours, percent, shareOf, type CtaKind } from "../../../../../../../../../../modules/rooms/rooms";
import {
  STATS_BUCKETS,
  STATS_BUCKET_LABELS,
  STATS_PRESETS,
  STATS_PRESET_LABELS,
  beforeTracking,
  fillTimeline,
  num,
  reportQuery,
  resetNote,
  showNum,
  statsHref,
  statsRange,
} from "../../../../../../../../../../modules/rooms/stats";

type Query = { range?: string; fromDate?: string; fromTime?: string; toDate?: string; toTime?: string; bucket?: string; error?: string; notice?: string };

function Tile({ label, value, note }: { label: string; value: string | number; note?: string | null }) {
  return (
    <div className="rounded-lg bg-canvas p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {note ? <dd className="text-xs text-muted">{note}</dd> : null}
    </div>
  );
}

/** "12%" of a whole, or nothing when either count is missing. */
function share(part: number | null, whole: number | null): string | null {
  return part == null || whole == null ? null : shareOf(part, whole);
}

/**
 * A room's stats for admins (Manage Rooms): counts only, never names or emails. The range lives in
 * the URL (?range=, custom dates in the organization's time zone, ?bucket=), so a view can be shared.
 * PubCommand platform admins also get Reset stats / Undo reset.
 */
export default async function RoomStatsPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<Query> }) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const base = `/rooms/${roomId}/stats`;
  let data;
  try {
    await brandRoom(api, roomId, ctx.brand.id);
    const zone = await roomsZone(ctx.resolved.id);
    const range = statsRange(query, zone);
    const [report, mayReset] = await Promise.all([api.stats(roomId, reportQuery(range)), mayResetRoomStats(ctx)]);
    data = { report, zone, range, mayReset };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { report: r, zone, range, mayReset } = data;
  if (!r.questions || !Array.isArray(r.ctas)) {
    return <ApiProblem message="Webinar Rooms needs its latest update before stats can show here." />;
  }

  // What the page is looking at, kept on every form so actions come back to the same view.
  const current = new URLSearchParams();
  for (const key of ["range", "fromDate", "fromTime", "toDate", "toTime", "bucket"] as const) if (query[key]) current.set(key, query[key]!);
  const currentQuery = current.toString();

  const viewers = num(r.viewers);
  const watchers = num(r.watchers);
  const paid = num(r.paidMembers);
  const free = num(r.freeViewers);
  const peak = num(r.peakViewers);
  const ranged = Boolean(r.range);
  const shownFrom = r.range ? r.range.from : range.from?.toISOString() ?? null;
  const shownTo = r.range?.to ?? range.to?.toISOString() ?? new Date().toISOString();
  const reset = resetNote(r.range?.statsResetAt, zone);
  const points = r.range && Array.isArray(r.timeline) ? fillTimeline(r.timeline, r.range) : null;
  const legacyHours = !points && Array.isArray(r.joinsByHour) ? fillJoinHours(r.joinsByHour) : null;
  const sources = Array.isArray(r.sources) ? r.sources : null;
  const sourceTotal = sources ? Math.max(1, sources.reduce((sum, s) => sum + s.viewers, 0)) : 1;

  return (
    <div className="space-y-4">
      <Flash error={query.error ?? range.error ?? undefined} notice={query.notice} />

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Date and time</h2>
        <nav className="mt-3 flex flex-wrap gap-1" aria-label="Stats range">
          {STATS_PRESETS.filter((p) => p !== "custom").map((preset) => (
            <Link
              key={preset}
              href={statsHref(base, { range: preset, bucket: range.bucket })}
              aria-current={range.preset === preset ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${range.preset === preset ? "bg-accent text-white" : "border border-line text-ink hover:bg-canvas"}`}
            >
              {STATS_PRESET_LABELS[preset]}
            </Link>
          ))}
        </nav>
        <form method="get" action={base} className="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="range" value="custom" />
          {range.bucket !== "auto" ? <input type="hidden" name="bucket" value={range.bucket} /> : null}
          <fieldset className="flex flex-wrap items-end gap-2">
            <legend className="mb-1 text-xs font-medium text-muted">{STATS_PRESET_LABELS.custom}: from</legend>
            <input type="date" name="fromDate" defaultValue={range.fromDate} aria-label="Start date" className="pc-control" />
            <input type="time" name="fromTime" defaultValue={range.fromTime} aria-label="Start time" className="pc-control" />
          </fieldset>
          <fieldset className="flex flex-wrap items-end gap-2">
            <legend className="mb-1 text-xs font-medium text-muted">to</legend>
            <input type="date" name="toDate" defaultValue={range.toDate} aria-label="End date" className="pc-control" />
            <input type="time" name="toTime" defaultValue={range.toTime} aria-label="End time" className="pc-control" />
          </fieldset>
          <Button type="submit" variant="secondary">
            Show range
          </Button>
        </form>
        <form method="get" action={base} className="mt-3 flex flex-wrap items-end gap-2">
          {[...current.entries()].filter(([key]) => key !== "bucket").map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Timeline step</span>
            <select name="bucket" defaultValue={range.bucket} className="pc-control">
              {STATS_BUCKETS.map((b) => (
                <option key={b} value={b}>
                  {STATS_BUCKET_LABELS[b]}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="ghost">
            Apply
          </Button>
        </form>
        <p className="mt-3 text-xs text-muted">
          {shownFrom ? `From ${formatZoned(new Date(shownFrom), zone, { weekday: false, year: true })}` : "From the start"} to{" "}
          {range.to ? formatZoned(new Date(shownTo), zone, { weekday: false, year: true }) : "now"} · times in {zoneLabel(new Date(), zone)}
        </p>
        {!ranged ? <p className="mt-2 text-xs text-muted">This Webinar Rooms build reports all time only. Date ranges work after its next update.</p> : null}
        {r.range && beforeTracking(r.range) ? (
          <p className="mt-2 rounded-md bg-canvas px-3 py-2 text-xs text-muted">
            Minute-by-minute watch time and timed offer clicks only exist from {formatZoned(new Date(r.range.trackedSince!), zone, { weekday: false, year: true })}. Earlier sign-ups, questions
            and chat still count.
          </p>
        ) : null}
        {reset || mayReset ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
            {reset ? (
              <>
                <span className="font-medium">{reset}</span>
                {mayReset ? (
                  <form action={undoRoomStatsResetAction} className="inline">
                    <input type="hidden" name="roomId" value={roomId} />
                    <input type="hidden" name="query" value={currentQuery} />
                    <span aria-hidden className="text-muted">· </span>
                    <button type="submit" className="min-h-11 text-accent hover:underline">
                      Undo reset
                    </button>
                  </form>
                ) : null}
              </>
            ) : null}
            {mayReset ? (
              <form action={resetRoomStatsAction} className="ml-auto flex flex-wrap items-center gap-2">
                <input type="hidden" name="roomId" value={roomId} />
                <input type="hidden" name="query" value={currentQuery} />
                <span className="text-xs text-muted">Platform admins only. Counts start again from now; nothing is deleted.</span>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" name="confirm" required className="h-4 w-4" />
                  Sure
                </label>
                <Button type="submit" size="sm" variant="danger">
                  Reset stats
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Audience</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Tile label="Watching now" value={showNum(num(r.watchingNow))} />
          <Tile label="Viewers" value={showNum(viewers)} note="Came in or signed up in this range" />
          <Tile label="Paid members" value={showNum(paid)} note={share(paid, viewers)} />
          <Tile label="Free viewers" value={showNum(free)} note={share(free, viewers)} />
          <Tile label="Watchers" value={showNum(watchers)} note="Watched during this range" />
          <Tile label="Peak viewers" value={showNum(peak)} note={r.peakAt ? formatZoned(new Date(r.peakAt), zone, { weekday: false }) : null} />
          <Tile label="Avg. minutes watched" value={showNum(num(r.avgWatchMinutes))} note={watchers != null ? "Per watcher" : null} />
          <Tile label="Total watch hours" value={showNum(num(r.totalWatchHours))} />
          <Tile label="Stayed 10+ min" value={showNum(num(r.stayed10))} note={share(num(r.stayed10), watchers ?? viewers)} />
          <Tile label="Stayed 30+ min" value={showNum(num(r.stayed30))} note={share(num(r.stayed30), watchers ?? viewers)} />
          <Tile label="Stayed 60+ min" value={showNum(num(r.stayed60))} note={share(num(r.stayed60), watchers ?? viewers)} />
        </dl>
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Over time</h2>
        {points && r.range ? (
          <>
            <p className="text-xs text-muted">
              {STATS_BUCKET_LABELS[r.range.bucket]} · times in {zone}
            </p>
            <StatsTimeline points={points} bucket={r.range.bucket} zone={zone} />
          </>
        ) : legacyHours ? (
          <>
            <p className="text-xs text-muted">Joins per hour, last 48 hours · times in {zone}</p>
            <StatsTimeline points={legacyHours.map((h) => ({ at: h.hour, watchers: 0, joins: h.joins, clicks: 0 }))} bucket="hour" zone={zone} showWatchers={false} />
          </>
        ) : (
          <p className="mt-3 text-sm text-muted">—</p>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Offers</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Tile label="Offer clicks" value={showNum(num(r.ctaClicks))} />
          <Tile label="Viewers who clicked" value={showNum(num(r.clickedViewers))} />
          <Tile label="Click rate" value={num(r.clickRate) == null ? "—" : percent(r.clickRate!)} note={watchers != null ? "Watchers who clicked any offer" : "Viewers who clicked any offer"} />
        </dl>
        {r.ctas.length ? (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-2 font-medium">Call-to-action</th>
                <th className="py-2 text-right font-medium">Clicks</th>
                <th className="py-2 text-right font-medium">Unique clickers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.ctas.map((cta) => (
                <tr key={cta.id}>
                  <td className="py-2 [overflow-wrap:anywhere]">
                    {cta.name} <span className="text-xs text-muted">· {CTA_KIND_LABELS[cta.kind as CtaKind] ?? cta.kind}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{showNum(num(cta.clicks))}</td>
                  <td className="py-2 text-right tabular-nums">{showNum(num(cta.clickers))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-3 text-sm text-muted">No calls-to-action yet.</p>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Where viewers came from</h2>
        {sources == null ? (
          <p className="mt-3 text-sm text-muted">—</p>
        ) : sources.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No sign-ups in this range.</p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {sources.map((s) => (
              <li key={s.source}>
                <div className="flex justify-between gap-3">
                  <span className="[overflow-wrap:anywhere]">{s.source}</span>
                  <span className="tabular-nums text-muted">
                    {s.viewers.toLocaleString("en-US")} · {shareOf(s.viewers, sourceTotal)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-canvas" aria-hidden>
                  <div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(2, (s.viewers / sourceTotal) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {sources ? <p className="mt-2 text-xs text-muted">From each link&apos;s utm_source (or src). Top 10.</p> : null}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Questions and chat</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <Tile label="Questions" value={showNum(num(r.questions.total))} />
          <Tile label="New" value={showNum(num(r.questions.new))} />
          <Tile label="Answered" value={showNum(num(r.questions.answered))} />
          <Tile label="Chat messages" value={showNum(num(r.chatMessages))} note="Staff posts not counted" />
          <Tile label="People who chatted" value={showNum(num(r.chatters))} />
        </dl>
      </section>
    </div>
  );
}
