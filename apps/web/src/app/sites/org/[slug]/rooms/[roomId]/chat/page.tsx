import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteChannelAction, eventChatAction, saveChannelAction, saveEventChatsAction, saveRoomChatRulesAction, saveScriptAction } from "@/features/rooms/actions";
import { ChatRulesFields } from "@/features/rooms/chat-rules-form";
import type { RemoteBot, RemoteEventChat, RemoteRoom } from "@/features/rooms/client";
import { FormSwitches } from "@/features/rooms/form-switches";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, brandShared, brandThemes, roomsSiteDomain, roomsZone, unlessOlder } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { UnsavedGuard } from "@/features/rooms/unsaved-guard";
import { formatZoned, formatZonedDate } from "../../../../../../../../../../modules/miniblog/time";
import {
  EVENT_CHAT_ACTION_LABELS,
  EVENT_CHAT_AFTER,
  EVENT_CHAT_AFTER_LABELS,
  EVENT_CHAT_STATUS_LABELS,
  MODE_HAS_EVENT_CHATS,
  SCRIPT_MAX_LINES,
  chatRulesOf,
  chatRulesPartOf,
  eventChatButtons,
  eventChatsOf,
  formatScript,
  roomModeNow,
} from "../../../../../../../../../../modules/rooms/rooms";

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
    const { mode, switchingTo } = roomModeNow(room);
    const eventMode = MODE_HAS_EVENT_CHATS[switchingTo ?? mode];
    // Bots and event chats are null on Webinar Rooms builds from before them.
    const [channels, script, bots, eventChats, rooms, themes, zone] = await Promise.all([
      api.listChannels(roomId),
      api.getScript(roomId),
      unlessOlder(api.listBots(ctx.brand.id)),
      eventMode ? unlessOlder(api.listEventChats(roomId)) : Promise.resolve(null),
      api.listRooms(ctx.brand.id),
      brandThemes(api, ctx.brand.id),
      roomsZone(ctx.resolved.id),
    ]);
    data = { room, channels, script, bots, eventMode, eventChats, rooms, themes, zone };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, channels, script, bots, eventMode, eventChats, rooms, themes, zone } = data;
  const disabled = !access.can.write;
  const community = rooms.filter((r) => r.mode === "COMMUNITY" && r.id !== room.id);
  const brandRules = chatRulesOf(brandShared(themes).chatRules, roomsSiteDomain(api));
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <UnsavedGuard />
      <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Chat channels</h2>
        <p className="text-xs text-muted">
          Community rooms show every channel; other rooms use the first one. Locked channels are for announcements: viewers read them, and only admins, moderators, hosts and the bots ticked on the
          channel post. Hide messages and post as the host from Live controls.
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
                    Locked: admins, moderators and bots
                  </label>
                  <BotTicks bots={bots} picked={channel.botIds ?? []} />
                  {disabled ? null : (
                    <Button type="submit" size="sm" variant="secondary">
                      Save
                    </Button>
                  )}
                </fieldset>
              </form>
              <p className="mt-1 text-xs text-muted">
                Channel id (for bots): <span className="select-all font-mono">{channel.id}</span>
              </p>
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
              Locked: admins, moderators and bots
            </label>
            <BotTicks bots={bots} picked={[]} />
            <Button type="submit" size="sm">
              Add channel
            </Button>
          </form>
        )}
      </section>

      {eventMode ? <EventChatsSection room={room} community={community} chats={eventChats} zone={zone} disabled={disabled} /> : null}

      <form id="chat-rules" action={saveRoomChatRulesAction} className="max-w-3xl scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <div>
          <h2 className="text-base font-semibold">Chat rules for this room only</h2>
          <p className="text-xs text-muted">
            This room follows {ctx.brand.name}&apos;s{" "}
            <Link href="/rooms/chat-rules" className="text-accent hover:underline">
              chat rules
            </Link>
            . Change a rule here to make it different in this room; &quot;Use brand setting&quot; keeps the brand&apos;s.
          </p>
        </div>
        <fieldset disabled={disabled} className="min-w-0">
          <ChatRulesFields value={chatRulesPartOf(room.chatRules)} brand={brandRules} idPrefix="room-cr" />
        </fieldset>
        {disabled ? null : <Button type="submit">Save this room&apos;s rules</Button>}
      </form>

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

/** Which of the brand's bots may post in a locked channel (shown once Webinar Rooms has bots). */
function BotTicks({ bots, picked }: { bots: RemoteBot[] | null; picked: string[] }) {
  if (!bots) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      <input type="hidden" name="botsShown" value="yes" />
      {bots.length === 0 ? (
        <Link href="/rooms/bots" className="text-xs text-muted hover:underline">
          No bots yet
        </Link>
      ) : (
        bots.map((bot) => (
          <label key={bot.id} className="flex min-h-11 items-center gap-1.5 text-sm">
            <input type="checkbox" name="botIds" value={bot.id} defaultChecked={picked.includes(bot.id)} className="h-4 w-4" />
            {bot.name}
          </label>
        ))
      )}
    </span>
  );
}

/** Chat tab → Event chats: a chat per event (Live + chat and Evergreen rooms), and the list of past ones. */
function EventChatsSection({
  room,
  community,
  chats,
  zone,
  disabled,
}: {
  room: RemoteRoom;
  community: RemoteRoom[];
  chats: RemoteEventChat[] | null;
  zone: string;
  disabled: boolean;
}) {
  const settings = eventChatsOf(room.eventChats);
  const roomName = new Map(community.map((r) => [r.id, r.title]));
  const canKeep = Boolean(settings.communityRoomId);
  return (
    <section id="event-chats" className="max-w-3xl scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
      <form action={saveEventChatsAction} className="space-y-4">
        <input type="hidden" name="roomId" value={room.id} />
        <FormSwitches />
        <div>
          <h2 className="text-base font-semibold">Event chats</h2>
          <p className="text-xs text-muted">Give each event its own chat instead of one chat that runs on forever, and choose what happens to it when the event ends.</p>
        </div>
        <fieldset disabled={disabled} className="min-w-0 space-y-4">
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="ecPerEvent" defaultChecked={settings.perEvent} className="h-4 w-4" />
            A new chat for each event
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="ec-name">Chat name</Label>
            <Input id="ec-name" name="ecName" maxLength={80} defaultValue={settings.name} className="sm:w-80" />
            <p className="text-xs text-muted">{"{date}"} and {"{title}"} fill in with the event&apos;s date and the room&apos;s title.</p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">After the event</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {EVENT_CHAT_AFTER.map((a) => (
                <label
                  key={a}
                  className="flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-[#eef2ff] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40"
                >
                  <input type="radio" name="ecAfter" value={a} defaultChecked={settings.after === a} className="sr-only" />
                  <span className="text-sm font-semibold">{EVENT_CHAT_AFTER_LABELS[a][0]}</span>
                  <span className="text-xs text-muted">{EVENT_CHAT_AFTER_LABELS[a][1]}</span>
                </label>
              ))}
            </div>
          </div>
          <div data-when="ecAfter=keep|keepThenRemove" className="space-y-3 rounded-lg bg-canvas p-3">
            <div className="space-y-1.5">
              <Label htmlFor="ec-community">Community room that keeps the chats</Label>
              <select id="ec-community" name="ecCommunity" defaultValue={settings.communityRoomId ?? ""} className="pc-control w-full sm:w-80">
                <option value="">Pick a room</option>
                {community.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
              {community.length === 0 ? <p className="text-xs text-muted">This brand has no Community room yet. Add one from Rooms → New room.</p> : null}
            </div>
            <div data-when="ecAfter=keepThenRemove" className="space-y-1.5">
              <Label htmlFor="ec-days">Remove after (days)</Label>
              <Input id="ec-days" name="ecRemoveDays" type="number" inputMode="numeric" min={1} max={365} step={1} defaultValue={settings.removeAfterDays} className="w-28" />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="ecCloseOnEnd" defaultChecked={settings.closeOnEnd} className="h-4 w-4" />
              Close it for new messages when it moves (read only)
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="ecSignedUpOnly" defaultChecked={settings.signedUpOnly} className="h-4 w-4" />
            Only people who signed up for the event can chat in it
          </label>
        </fieldset>
        {disabled ? null : <Button type="submit">Save event chats</Button>}
      </form>

      <div className="space-y-2 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">This room&apos;s event chats</h3>
        {chats === null ? (
          <p className="text-xs text-muted">The list of event chats needs the latest Webinar Rooms.</p>
        ) : chats.length === 0 ? (
          <p className="text-sm text-muted">None yet. A chat appears here when an event starts.</p>
        ) : (
          <ul className="divide-y divide-line">
            {chats.map((chat) => (
              <li key={chat.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block font-medium [overflow-wrap:anywhere]">{chat.name}</span>
                  <span className="block text-xs text-muted">
                    {chat.eventStartsAt ? `${formatZoned(new Date(chat.eventStartsAt), zone)} · ` : ""}
                    {EVENT_CHAT_STATUS_LABELS[chat.status] ?? chat.status}
                    {chat.communityRoomId ? ` in ${roomName.get(chat.communityRoomId) ?? "a Community room"}` : ""} · {chat.messageCount} message{chat.messageCount === 1 ? "" : "s"}
                    {chat.removeAt && chat.status !== "removed" ? ` · removed ${formatZonedDate(new Date(chat.removeAt), zone)}` : ""}
                  </span>
                </span>
                {disabled ? null : (
                  <span className="flex flex-wrap gap-2">
                    {eventChatButtons(chat.status, canKeep).map((action) => (
                      <form key={action} action={eventChatAction}>
                        <input type="hidden" name="roomId" value={room.id} />
                        <input type="hidden" name="channelId" value={chat.id} />
                        <input type="hidden" name="eventAction" value={action} />
                        <Button type="submit" size="sm" variant={action === "remove" ? "danger" : "secondary"}>
                          {EVENT_CHAT_ACTION_LABELS[action]}
                        </Button>
                      </form>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {chats && !canKeep ? <p className="text-xs text-muted">To keep a chat in a Community room, pick the room above first.</p> : null}
      </div>
    </section>
  );
}
