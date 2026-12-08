import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage } from "@/features/rooms/server";
import { ApiProblem, ModeBadge, NotConnected, StatusBadge } from "@/features/rooms/ui";
import type { RemoteRoom } from "@/features/rooms/client";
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
  const base = access.api.config.publicUrl;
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
                <th className="px-3 py-2">Who may enter</th>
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
                    <a href={roomUrl(base, room.slug)} target="_blank" rel="noreferrer" className="block break-all text-xs text-accent hover:underline">
                      /r/{room.slug}
                    </a>
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={room.status} />
                  </td>
                  <td className="px-3 py-3">
                    <ModeBadge mode={roomModeNow(room).mode} pending={roomModeNow(room).switchingTo} />
                  </td>
                  <td className="px-3 py-3 text-muted">{GATE_LABELS[room.gate].split(":")[0]}</td>
                  <td className="px-3 py-3 text-muted">{room.stream?.name ?? "None"}</td>
                  <td className="px-3 py-3 text-right">
                    {access.can.live ? (
                      <Link href={`/rooms/${room.id}/live`} className="text-sm font-semibold text-accent hover:underline">
                        Live controls
                      </Link>
                    ) : null}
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
