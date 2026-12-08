import { Button, Input, Label } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { updateRoomAction } from "@/features/rooms/actions";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, isoToLocal, roomPublications, roomsZone } from "@/features/rooms/server";
import { ApiProblem, ModeBadge, NotConnected, StatusBadge } from "@/features/rooms/ui";
import { GATE_LABELS, GATES, SIDEBAR_LABELS, SIDEBARS, formatWatch, roomModeNow, roomUrl } from "../../../../../../../../../modules/rooms/rooms";

export default async function RoomSettingsPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    const room = await brandRoom(api, roomId, ctx.brand.id);
    const [streams, pubs, zone, report] = await Promise.all([api.listStreams(ctx.brand.id), roomPublications(ctx.resolved.id, ctx.brand.id), roomsZone(ctx.resolved.id), api.report(roomId)]);
    data = { room, streams, pubs, zone, report };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, streams, pubs, zone, report } = data;
  const url = roomUrl(api.config.publicUrl, room.slug);
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{room.title}</h2>
          <StatusBadge status={room.status} />
          <ModeBadge mode={roomModeNow(room).mode} pending={roomModeNow(room).switchingTo} />
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-sm text-accent hover:underline">
          {url}
        </a>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {[
            ["Viewers", report.viewers],
            ["Members", report.members],
            ["Sign-ups", report.signups],
            ["Avg. watched", formatWatch(report.avgWatchedSeconds)],
            ["Offer clicks", report.ctaClicks],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-lg bg-canvas p-3">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <form action={updateRoomAction} className="max-w-3xl space-y-5 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <fieldset disabled={disabled} className="space-y-4">
          <h3 className="text-base font-semibold">Details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="s-title">Title</Label>
              <Input id="s-title" name="title" required maxLength={200} defaultValue={room.title} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-slug">Link name</Label>
              <Input id="s-slug" name="slug" required maxLength={80} pattern="[a-z0-9-]{2,80}" defaultValue={room.slug} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-subtitle">Subtitle</Label>
              <Input id="s-subtitle" name="subtitle" maxLength={300} defaultValue={room.subtitle} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-host">Host</Label>
              <Input id="s-host" name="hostName" maxLength={120} defaultValue={room.hostName} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-starts">Starts ({zone})</Label>
              <Input id="s-starts" name="startsAt" type="datetime-local" defaultValue={isoToLocal(room.startsAt, zone)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-stream">Stream</Label>
              <select id="s-stream" name="streamId" className="pc-control w-full" defaultValue={room.streamId ?? ""}>
                <option value="">No stream</option>
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-sidebar">Beside the stream</Label>
            <select id="s-sidebar" name="sidebar" className="pc-control w-full sm:w-64" defaultValue={room.sidebar}>
              {SIDEBARS.map((s) => (
                <option key={s} value={s}>
                  {SIDEBAR_LABELS[s]}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted">Chat or the private Q&amp;A box, never both. Questions are seen only by staff.</p>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="questionsEnabled" defaultChecked={room.questionsEnabled} className="h-4 w-4" />
            Viewers can send questions
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="s-offline">Message while offline</Label>
            <Input id="s-offline" name="offlineMessage" maxLength={500} defaultValue={room.offlineMessage} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-recording">Recording (for Evergreen)</Label>
            <Input id="s-recording" name="recordingUrl" type="url" maxLength={2000} placeholder="https://…" defaultValue={room.recordingUrl ?? ""} />
          </div>
        </fieldset>

        <fieldset disabled={disabled} className="space-y-3 border-t border-line pt-4">
          <h3 className="text-base font-semibold">Who may enter</h3>
          <div className="space-y-2">
            {GATES.map((gate) => (
              <label key={gate} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="gate" value={gate} defaultChecked={room.gate === gate} className="h-4 w-4" />
                {GATE_LABELS[gate]}
              </label>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Free sign-up subscribes them to</p>
              <p className="text-xs text-muted">Used when the gate is Free sign-up. {access.ctx.brand.name}&apos;s free publications.</p>
              {pubs.free.length ? (
                pubs.free.map((p) => (
                  <label key={p.id} className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" name="signupPublicationIds" value={p.id} defaultChecked={room.signupPublicationIds.includes(p.id)} className="h-4 w-4" />
                    {p.name}
                  </label>
                ))
              ) : (
                <p className="text-xs text-muted">No free publications in Publication Setup.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Members of</p>
              <p className="text-xs text-muted">Used when the gate is Paid members only. None ticked = any paying member.</p>
              {pubs.paid.length ? (
                pubs.paid.map((p) => (
                  <label key={p.id} className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" name="accessPublicationIds" value={p.id} defaultChecked={room.accessPublicationIds.includes(p.id)} className="h-4 w-4" />
                    {p.name}
                  </label>
                ))
              ) : (
                <p className="text-xs text-muted">No paid publications in Publication Setup.</p>
              )}
            </div>
          </div>
          <p className="text-xs text-muted">Members sign in with their website account (Websites → Members). Rooms keeps only their member id.</p>
        </fieldset>
        {disabled ? <p className="text-sm text-muted">You can look but not change this room.</p> : <Button type="submit">Save room</Button>}
      </form>
    </div>
  );
}
