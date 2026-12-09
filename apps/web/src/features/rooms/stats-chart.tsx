import { bucketLabel, type ReportBucket, type TimelinePoint } from "../../../../../modules/rooms/stats";

const WATCHERS = "#2563eb";
const JOINS = "#98a2b3";
const CLICKS = "#f79009";

/** Round numbers for the axis: 0 … a tidy top at or above max. */
function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/**
 * A room's audience over time, drawn on the server as SVG (like the Calendar analytics charts):
 * watchers as a line, joins and offer clicks as bars, one shared scale. Hover a bucket for its counts.
 */
export function StatsTimeline({ points, bucket, zone, showWatchers = true }: { points: TimelinePoint[]; bucket: ReportBucket; zone: string; showWatchers?: boolean }) {
  const W = 720;
  const H = 240;
  const pad = { l: 40, r: 12, t: 12, b: 28 };
  const max = Math.max(0, ...points.flatMap((p) => [showWatchers ? p.watchers : 0, p.joins, p.clicks]));
  const ticks = axisTicks(max);
  const top = ticks[ticks.length - 1]!;
  const n = Math.max(1, points.length);
  const slot = (W - pad.l - pad.r) / n;
  const cx = (i: number) => pad.l + slot * (i + 0.5);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const barW = Math.max(1, Math.min(12, slot * 0.38));
  const spansDays = points.length > 1 && new Date(points[points.length - 1]!.at).getTime() - new Date(points[0]!.at).getTime() >= 86_400_000;
  const label = (at: string) => bucketLabel(at, bucket, zone, spansDays && bucket !== "day");
  const every = Math.max(1, Math.ceil(points.length / 6));
  const line = points.map((p, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)},${y(p.watchers).toFixed(1)}`).join("");
  const totals = points.reduce((t, p) => ({ joins: t.joins + p.joins, clicks: t.clicks + p.clicks, peak: Math.max(t.peak, p.watchers) }), { joins: 0, clicks: 0, peak: 0 });

  if (points.length === 0) return <p className="mt-3 text-sm text-muted">Nothing happened in this range yet.</p>;

  return (
    <figure className="mt-3 min-w-0">
      <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {showWatchers ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: WATCHERS }} aria-hidden /> Watchers
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: JOINS }} aria-hidden /> Joins
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CLICKS }} aria-hidden /> Offer clicks
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Audience over time: ${showWatchers ? `up to ${totals.peak} watching at once, ` : ""}${totals.joins} joins, ${totals.clicks} offer clicks`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#eaecf0" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#667085">
              {t.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <g key={p.at}>
            <title>{`${label(p.at)}: ${showWatchers ? `${p.watchers} watching, ` : ""}${p.joins} joined, ${p.clicks} clicked`}</title>
            <rect x={cx(i) - slot / 2} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent" />
            {p.joins ? <rect x={cx(i) - barW - 0.5} y={y(p.joins)} width={barW} height={y(0) - y(p.joins)} rx="1.5" fill={JOINS} /> : null}
            {p.clicks ? <rect x={cx(i) + 0.5} y={y(p.clicks)} width={barW} height={y(0) - y(p.clicks)} rx="1.5" fill={CLICKS} /> : null}
          </g>
        ))}
        {showWatchers ? <path d={line} fill="none" stroke={WATCHERS} strokeWidth="2" strokeLinejoin="round" pointerEvents="none" /> : null}
        {points.length === 1 && showWatchers ? <circle cx={cx(0)} cy={y(points[0]!.watchers)} r="3" fill={WATCHERS} /> : null}
        {points.map((p, i) =>
          i % every === 0 ? (
            <text key={`l-${p.at}`} x={i === 0 && points.length > 1 ? pad.l : cx(i)} y={H - 8} textAnchor={i === 0 && points.length > 1 ? "start" : "middle"} fontSize="11" fill="#667085">
              {label(p.at)}
            </text>
          ) : null,
        )}
      </svg>
    </figure>
  );
}
