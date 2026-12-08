import { Button, Input, Label } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteStreamAction, saveStreamAction } from "@/features/rooms/actions";
import type { RemoteStream } from "@/features/rooms/client";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, roomPublications } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";

type Pub = { id: string; name: string };

function StreamFields({ stream, pubs, prefix }: { stream: RemoteStream | null; pubs: Pub[]; prefix: string }) {
  const text = (key: keyof RemoteStream, label: string, placeholder: string, help?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${prefix}-${key}`}>{label}</Label>
      <Input id={`${prefix}-${key}`} name={key} maxLength={key === "playbackUrl" ? 2000 : 300} placeholder={placeholder} defaultValue={(stream?.[key] as string | null) ?? ""} />
      {help ? <p className="text-xs text-muted">{help}</p> : null}
    </div>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-name`}>Name</Label>
        <Input id={`${prefix}-name`} name="name" required maxLength={120} defaultValue={stream?.name ?? ""} placeholder="Main studio" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-pub`}>Publication (optional)</Label>
        <select id={`${prefix}-pub`} name="publicationRef" className="pc-control w-full" defaultValue={stream?.publicationRef ?? ""}>
          <option value="">None</option>
          {pubs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {text("playbackUrl", "Playback URL", "https://….m3u8", "From the IVS channel page.")}
      {text("ingestServer", "Ingest server", "rtmps://…", "OBS or Restream sends here. The stream key is never stored.")}
      {text("ivsChannelArn", "IVS channel ARN", "arn:aws:ivs:us-east-1:…")}
      {text("chatRoomArn", "IVS chat room ARN", "arn:aws:ivschat:…")}
      {text("modChatRoomArn", "Moderator chat room ARN", "arn:aws:ivschat:…")}
    </div>
  );
}

export default async function StreamsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    const [streams, pubs] = await Promise.all([api.listStreams(ctx.brand.id), roomPublications(ctx.resolved.id, ctx.brand.id)]);
    data = { streams, pubs: pubs.all };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { streams, pubs } = data;
  const pubName = new Map(pubs.map((p) => [p.id, p.name]));
  const canManage = access.can.manage;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-2xl text-sm text-muted">
        A stream is one Amazon IVS channel and its chat rooms: one per show that can be live at the same time. Several rooms can share a stream; a room can only use {ctx.brand.name}&apos;s streams.
      </p>
      {streams.length === 0 ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">No streams for {ctx.brand.name} yet.</div> : null}
      <ul className="space-y-3">
        {streams.map((stream) => {
          const rooms = stream._count?.rooms ?? 0;
          return (
            <li key={stream.id} className="rounded-xl border border-line bg-white p-4">
              <details>
                <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="font-semibold [overflow-wrap:anywhere]">{stream.name}</span>
                    <span className="block text-xs text-muted">
                      {stream.publicationRef ? (pubName.get(stream.publicationRef) ?? "Unknown publication") : "No publication"} · {rooms} room{rooms === 1 ? "" : "s"} ·{" "}
                      {stream.playbackUrl ? "Playback set" : "No playback URL yet"}
                    </span>
                  </span>
                  <span className="text-sm text-accent">{canManage ? "Edit" : "View"}</span>
                </summary>
                <form action={saveStreamAction} className="mt-4 space-y-4">
                  <input type="hidden" name="streamId" value={stream.id} />
                  <fieldset disabled={!canManage}>
                    <StreamFields stream={stream} pubs={pubs} prefix={`s${stream.id}`} />
                  </fieldset>
                  {canManage ? <Button type="submit">Save stream</Button> : null}
                </form>
                {canManage ? (
                  <form action={deleteStreamAction} className="mt-3">
                    <input type="hidden" name="streamId" value={stream.id} />
                    <Button type="submit" variant="danger" size="sm" disabled={rooms > 0} title={rooms > 0 ? "Move its rooms to another stream first" : undefined}>
                      Delete stream
                    </Button>
                    {rooms > 0 ? <p className="mt-1 text-xs text-muted">Rooms use this stream, so it cannot be deleted.</p> : null}
                  </form>
                ) : null}
              </details>
            </li>
          );
        })}
      </ul>
      {canManage ? (
        <form action={saveStreamAction} className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">Add a stream</h2>
          <StreamFields stream={null} pubs={pubs} prefix="new" />
          <Button type="submit">Add stream</Button>
        </form>
      ) : (
        <p className="text-sm text-muted">Organization admins add and edit streams.</p>
      )}
    </div>
  );
}
