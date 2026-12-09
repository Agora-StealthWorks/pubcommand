import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import type { RemoteRegistration } from "@/features/rooms/client";
import { roomsPage } from "@/features/rooms/guard";
import { CopyButton } from "@/features/rooms/link-builder";
import { apiErrorMessage, brandRoom, roomsZone } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { formatZoned } from "../../../../../../../../../../modules/miniblog/time";
import { formatDuration } from "../../../../../../../../../../modules/rooms/rooms";

/**
 * A room's sign-ups for staff with Manage: names, phone, answers and personal links. Contact details
 * stay on this screen (never in audit metadata or logs).
 */
export default async function RoomSignupsPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ cursor?: string }> }) {
  const { slug, roomId } = await params;
  const { cursor } = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data: { list: RemoteRegistration[]; next: string | null; zone: string } | null = null;
  let older = false;
  try {
    await brandRoom(api, roomId, ctx.brand.id);
    const zone = await roomsZone(ctx.resolved.id);
    const page = await api.registrations(roomId, { limit: 50, cursor: cursor && /^[\w-]{1,200}$/.test(cursor) ? cursor : null }).catch((error: unknown) => {
      // An older Webinar Rooms build has no sign-up list yet.
      if (error && typeof error === "object" && "status" in error && error.status === 404) return null;
      throw error;
    });
    if (page) data = { list: page.registrations, next: page.nextCursor, zone };
    else older = true;
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  if (older || !data) return <ApiProblem message="Webinar Rooms needs its latest update before sign-ups can show here." />;
  const { list, next, zone } = data;
  const when = (iso: string | null) => (iso ? formatZoned(new Date(iso), zone) : "—");
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Newest first. Staff only: keep these details inside PubCommand. Times in {zone}.</p>
      {list.length === 0 ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">{cursor ? "No more sign-ups." : "No sign-ups yet. Share the room from the Links tab."}</div> : null}
      {list.length ? (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[48rem] text-left text-sm">
            <thead className="bg-canvas text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Phone</th>
                <th className="px-3 py-2 font-medium">Session</th>
                <th className="px-3 py-2 font-medium">Joined</th>
                <th className="px-3 py-2 font-medium">Watched</th>
                <th className="px-3 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">Answer</th>
                <th className="px-3 py-2 font-medium">Personal link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-3 py-2">{[r.firstName, r.lastName].filter(Boolean).join(" ") || (r.memberId ? "Member" : "—")}</td>
                  <td className="px-3 py-2">
                    {r.phone ?? "—"}
                    {r.phone && r.smsConsentAt ? <span className="block text-xs text-muted">Texts OK</span> : null}
                  </td>
                  <td className="px-3 py-2">{when(r.sessionStartsAt)}</td>
                  <td className="px-3 py-2">{when(r.joinedAt)}</td>
                  <td className="px-3 py-2 tabular-nums">{r.watchedSeconds ? formatDuration(r.watchedSeconds) : "—"}</td>
                  <td className="px-3 py-2">{r.source ?? "—"}</td>
                  <td className="max-w-[16rem] px-3 py-2 [overflow-wrap:anywhere]">{r.answer ?? "—"}</td>
                  <td className="px-3 py-2">
                    <CopyButton value={r.joinLink} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="flex gap-3 text-sm">
        {cursor ? (
          <Link href={`/rooms/${roomId}/signups`} className="text-accent hover:underline">
            ← Newest
          </Link>
        ) : null}
        {next ? (
          <Link href={`/rooms/${roomId}/signups?cursor=${encodeURIComponent(next)}`} className="text-accent hover:underline">
            Older →
          </Link>
        ) : null}
      </div>
    </div>
  );
}
