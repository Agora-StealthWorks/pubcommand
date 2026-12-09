import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage } from "@/features/rooms/server";
import { ApiProblem, ModeBadge, NotConnected, StatusBadge } from "@/features/rooms/ui";
import type { RemoteRoom } from "@/features/rooms/client";
import { duplicateRoomAction } from "@/features/rooms/actions";
import { staffRoomHref } from "@/features/live-rooms-sso/token";
import { GATE_LABELS, roomModeNow, roomUrl } from "../../../../../../../../modules/rooms/rooms";

export default async function RoomsListPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  let rooms: RemoteRoom[] = [];
  let problem: string | null = null;
  try {
    rooms = await access.api.listRooms(access.ctx.brand.id);
  } catch (error) {
    problem = apiErrorMessage(error);
  }
  const base = await brandRoomsOrigin(access.api, access.ctx.brand.id);
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">Each room is one link viewers open. A brand can have any number of rooms; several rooms can share a stream.</p>
        {access.can.write ? (
          <Link href="/rooms/new" className="inline-flex min-h-11 items-center rounded-md border border-accent bg-accent px-3.5 text-sm font-semibold text-white hover:bg-[#1e40af]">
            New room
          </Link>
        ) : null}
      </div>
      {problem ? <ApiProblem message={problem} /> : null}
      {!problem && rooms.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-6 text-sm text-muted">No rooms for {access.ctx.brand.name} yet.</div>
      ) : null}
      {rooms.length ? (
        <TableScroll>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Room</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Who gets in</th>
                <th className="px-3 py-2">Stream</th>
                <th className="px-3 py-2"> </th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((room) => (
                <tr key={room.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-3">
                    <Link href={`/rooms/${room.id}`} className="font-semibold text-ink hover:underline">
                      {room.title}
                    </Link>
                    <a href={staffRoomHref(roomUrl(base, room.slug))} target="_blank" rel="noreferrer" className="block break-all text-xs text-accent hover:underline">
                      /live/{room.slug}
                    </a>
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={room.status} />
                  </td>
                  <td className="px-3 py-3">
                    <ModeBadge mode={roomModeNow(room).mode} pending={roomModeNow(room).switchingTo} />
                  </td>
                  <td className="px-3 py-3 text-muted">{GATE_LABELS[room.gate]}</td>
                  <td className="px-3 py-3 text-muted">{room.stream?.name ?? "None"}</td>
                  <td className="px-3 py-3 text-right align-top">
                    <div className="flex flex-col items-end gap-1">
                      {access.can.live ? (
                        <Link href={`/rooms/${room.id}/live`} className="text-sm font-semibold text-accent hover:underline">
                          Live controls
                        </Link>
                      ) : null}
                      {access.can.write ? (
                        <details className="group text-left">
                          <summary className="cursor-pointer list-none text-right text-sm font-semibold text-accent hover:underline">Duplicate</summary>
                          <form action={duplicateRoomAction} className="mt-2 w-64 space-y-2 rounded-lg border border-line bg-white p-3 shadow-sm">
                            <input type="hidden" name="roomId" value={room.id} />
                            <label className="block text-xs font-semibold text-ink" htmlFor={`dup-title-${room.id}`}>Name</label>
                            <input id={`dup-title-${room.id}`} name="title" required maxLength={200} defaultValue={`${room.title} (copy)`.slice(0, 200)} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" />
                            <label className="block text-xs font-semibold text-ink" htmlFor={`dup-slug-${room.id}`}>Address</label>
                            <div className="flex items-center gap-1 text-xs text-muted">
                              /live/
                              <input id={`dup-slug-${room.id}`} name="slug" required maxLength={80} pattern="[a-z0-9\-]{2,80}" defaultValue={`${room.slug.slice(0, 75)}-copy`} className="w-full rounded-md border border-line px-2 py-1.5 text-sm text-ink" />
                            </div>
                            <p className="text-xs text-muted">Copies every setting, the calls-to-action, pre-loaded chat and channels. Not sign-ups, questions or messages. The copy starts off air.</p>
                            <button className="min-h-9 w-full rounded-md border border-accent bg-accent px-3 text-sm font-semibold text-white hover:bg-[#1e40af]">Duplicate room</button>
                          </form>
                        </details>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </div>
  );
}
