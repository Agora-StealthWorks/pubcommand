import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteChannelAction, saveChannelAction, saveScriptAction } from "@/features/rooms/actions";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { SCRIPT_MAX_LINES, formatScript } from "../../../../../../../../../../modules/rooms/rooms";

export default async function RoomChatPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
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
    const [channels, script] = await Promise.all([api.listChannels(roomId), api.getScript(roomId)]);
    data = { room, channels, script };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, channels, script } = data;
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Chat channels</h2>
        <p className="text-xs text-muted">
          Community rooms show every channel; other rooms use the first one. Staff-only channels are for announcements: viewers read them but only staff post. Hide messages and post as the host
          from Live controls.
        </p>
        <ul className="divide-y divide-line">
          {channels.map((channel) => (
            <li key={channel.id} className="py-3">
              <form action={saveChannelAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="channelId" value={channel.id} />
                <fieldset disabled={disabled} className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor={`ch-${channel.id}`}>Name</Label>
                    <Input id={`ch-${channel.id}`} name="name" required maxLength={60} defaultValue={channel.name} className="w-48" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`co-${channel.id}`}>Order</Label>
                    <Input id={`co-${channel.id}`} name="sortOrder" type="number" inputMode="numeric" defaultValue={channel.sortOrder} className="w-20" />
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" name="staffOnly" defaultChecked={channel.staffOnly} className="h-4 w-4" />
                    Staff only
                  </label>
                  {disabled ? null : (
                    <Button type="submit" size="sm" variant="secondary">
                      Save
                    </Button>
                  )}
                </fieldset>
              </form>
              {disabled || channels.length <= 1 ? null : (
                <form action={deleteChannelAction} className="mt-2 flex flex-wrap items-center gap-3">
                  <input type="hidden" name="roomId" value={room.id} />
                  <input type="hidden" name="channelId" value={channel.id} />
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" name="confirm" required className="h-4 w-4" />
                    Delete its messages too
                  </label>
                  <Button type="submit" size="sm" variant="danger">
                    Delete {channel.name} and its messages
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {channels.length === 0 ? <p className="text-sm text-muted">No channels yet. Add one below.</p> : null}
        {disabled ? null : (
          <form action={saveChannelAction} className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="sortOrder" value={channels.length} />
            <div className="space-y-1.5">
              <Label htmlFor="ch-new">New channel</Label>
              <Input id="ch-new" name="name" required maxLength={60} placeholder="Trade ideas" className="w-48" />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="staffOnly" className="h-4 w-4" />
              Staff only
            </label>
            <Button type="submit" size="sm">
              Add channel
            </Button>
          </form>
        )}
      </section>

      <form action={saveScriptAction} className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <h2 className="text-base font-semibold">Evergreen chat script</h2>
        <p className="text-xs text-muted">
          Messages that appear in an Evergreen room at set times of the recording. One per line: <span className="font-mono">time, name, message</span> (time as 1:15 or seconds). You can paste
          three columns from a spreadsheet. What viewers type in an Evergreen room goes privately to the host. Up to {SCRIPT_MAX_LINES} messages; saving replaces the whole script.
        </p>
        <Textarea
          name="script"
          rows={12}
          disabled={disabled}
          defaultValue={formatScript(script)}
          placeholder={"0:30, Dana, Just joined from Ohio!\n2:05, Host, Welcome everyone, questions go in the box."}
          className="font-mono text-xs"
        />
        <p className="text-xs text-muted">{script.length} message{script.length === 1 ? "" : "s"} saved.</p>
        {disabled || script.length === 0 ? null : (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="confirmClear" className="h-4 w-4" />
            Clear the whole script (only when saving an empty box)
          </label>
        )}
        {disabled ? null : <Button type="submit">Save script</Button>}
      </form>
    </div>
  );
}
