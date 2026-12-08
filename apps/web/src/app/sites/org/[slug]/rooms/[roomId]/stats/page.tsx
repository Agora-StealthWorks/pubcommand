import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, roomsZone } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { formatZoned } from "../../../../../../../../../../modules/miniblog/time";
import { CTA_KIND_LABELS, fillJoinHours, percent, shareOf, type CtaKind } from "../../../../../../../../../../modules/rooms/rooms";

function Tile({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="rounded-lg bg-canvas p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {note ? <dd className="text-xs text-muted">{note}</dd> : null}
    </div>
  );
}

/** A room's stats for admins (Manage Rooms): counts only, never names or emails. */
export default async function RoomStatsPage({ params }: { params: Promise<{ slug: string; roomId: string }> }) {
  const { slug, roomId } = await params;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    await brandRoom(api, roomId, ctx.brand.id);
    const [report, zone] = await Promise.all([api.report(roomId), roomsZone(ctx.resolved.id)]);
    data = { report, zone };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { report: r, zone } = data;
  if (!r.questions || !Array.isArray(r.ctas) || !Array.isArray(r.joinsByHour)) {
    return <ApiProblem message="Webinar Rooms needs its latest update before stats can show here." />;
  }
  const hours = fillJoinHours(r.joinsByHour);
  const peak = Math.max(1, ...hours.map((h) => h.joins));
  const totalJoins = hours.reduce((sum, h) => sum + h.joins, 0);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Audience</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Tile label="Watching now" value={r.watchingNow} />
          <Tile label="Viewers" value={r.viewers} note="Everyone who came in" />
          <Tile label="Paid members" value={r.paidMembers} note={shareOf(r.paidMembers, r.viewers)} />
          <Tile label="Free viewers" value={r.freeViewers} note={shareOf(r.freeViewers, r.viewers)} />
          <Tile label="Avg. minutes watched" value={r.avgWatchMinutes} />
          <Tile label="Stayed 10+ min" value={r.stayed10} note={shareOf(r.stayed10, r.viewers)} />
          <Tile label="Stayed 30+ min" value={r.stayed30} note={shareOf(r.stayed30, r.viewers)} />
        </dl>
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Offers</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Tile label="Offer clicks" value={r.ctaClicks} />
          <Tile label="Viewers who clicked" value={r.clickedViewers} />
          <Tile label="Click rate" value={percent(r.clickRate)} note="Viewers who clicked any offer" />
        </dl>
        {r.ctas.length ? (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-2 font-medium">Call-to-action</th>
                <th className="py-2 text-right font-medium">Clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.ctas.map((cta) => (
                <tr key={cta.id}>
                  <td className="py-2 [overflow-wrap:anywhere]">
                    {cta.name} <span className="text-xs text-muted">· {CTA_KIND_LABELS[cta.kind as CtaKind] ?? cta.kind}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{cta.clicks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-3 text-sm text-muted">No calls-to-action yet.</p>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Questions and chat</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <Tile label="Questions" value={r.questions.total} />
          <Tile label="New" value={r.questions.new} />
          <Tile label="Answered" value={r.questions.answered} />
          <Tile label="Chat messages" value={r.chatMessages} note="Staff posts not counted" />
          <Tile label="People who chatted" value={r.chatters} />
        </dl>
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Joins, last 48 hours</h2>
        <p className="text-xs text-muted">
          {totalJoins} join{totalJoins === 1 ? "" : "s"} · times in {zone}
        </p>
        <div className="mt-3 flex h-32 items-end gap-px" role="img" aria-label={`Joins per hour for the last 48 hours, ${totalJoins} in all`}>
          {hours.map((h) => (
            <div
              key={h.hour}
              title={`${formatZoned(new Date(h.hour), zone)}: ${h.joins}`}
              className="flex-1 rounded-t bg-accent"
              style={{ height: `${h.joins ? Math.max(4, (h.joins / peak) * 100) : 1}%`, opacity: h.joins ? 1 : 0.2 }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted">
          <span>{formatZoned(new Date(hours[0]!.hour), zone)}</span>
          <span>now</span>
        </div>
      </section>
    </div>
  );
}
