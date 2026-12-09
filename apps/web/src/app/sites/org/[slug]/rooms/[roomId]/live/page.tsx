import { Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { AutoRefresh } from "@/features/promos/auto-refresh";
import { hostPostAction, questionStatusAction, setMessageHiddenAction, setRoomModeAction, setRoomStatusAction, setSidebarAction, showCtasAction } from "@/features/rooms/actions";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, roomCtas, roomsZone } from "@/features/rooms/server";
import { ApiProblem, ModeBadge, NotConnected, StatusBadge } from "@/features/rooms/ui";
import { formatZoned } from "../../../../../../../../../../modules/miniblog/time";
import { CTA_KIND_LABELS, MODE_HAS_SIDEBAR, MODE_LABELS, ROOM_MODES, SIDEBAR_LABELS, SIDEBARS, ctaGroups, ctaOnAir, ctaWhen, folderFilter, roomModeNow } from "../../../../../../../../../../modules/rooms/rooms";

export default async function LiveControlsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; roomId: string }>;
  searchParams: Promise<{ error?: string; notice?: string; questions?: string; folder?: string }>;
}) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.live");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const showDone = query.questions === "done";
  let data;
  try {
    const room = await brandRoom(api, roomId, ctx.brand.id);
    const [questions, zone, channels, messages, ctaList] = await Promise.all([
      api.listQuestions(roomId, showDone ? "ANSWERED" : "NEW"),
      roomsZone(ctx.resolved.id),
      api.listChannels(roomId),
      api.listMessages(roomId),
      roomCtas(api, room),
    ]);
    data = { room, questions, zone, channels, messages: messages.slice(0, 60), ...ctaList };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, questions, zone, channels, messages, ctas, folders } = data;
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const view = folderFilter(query.folder, folders);
  const currentFolder = folders.find((f) => f.id === view) ?? null;
  const shown = ctaGroups(ctas, folders, view).flatMap((g) => g.ctas);
  const live = room.status === "LIVE";
  const { mode: modeNow, switchingTo } = roomModeNow(room);
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{room.title}</h2>
              <StatusBadge status={room.status} />
              <ModeBadge mode={modeNow} pending={switchingTo} />
            </div>
            <p className="mt-1 text-xs text-muted">
              {live && room.wentLiveAt ? `Live since ${formatZoned(new Date(room.wentLiveAt), zone)}` : room.videoSource === "EMBED" ? "Video: a YouTube, Vimeo or Wistia link (Settings)." : room.stream?.name ? `Stream: ${room.stream.name}` : "No stream picked (Settings)."} · refreshes every 5s (<AutoRefresh everyMs={5000} />)
            </p>
          </div>
          <form action={setRoomStatusAction}>
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="status" value={live ? "OFFLINE" : "LIVE"} />
            <Button type="submit" variant={live ? "danger" : "primary"}>
              {live ? "Go offline" : "Go live"}
            </Button>
          </form>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold">Mode</h3>
        <p className="text-xs text-muted">Viewers see &quot;Transforming room in 3-2-1&quot; and stay in the room. The video keeps playing when both modes have video.</p>
        <div className="flex flex-wrap gap-2">
          {ROOM_MODES.map((mode) => {
            const current = (switchingTo ?? modeNow) === mode;
            return (
              <form key={mode} action={setRoomModeAction}>
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="mode" value={mode} />
                <Button type="submit" variant={current ? "primary" : "secondary"} disabled={current} aria-pressed={current}>
                  {MODE_LABELS[mode]}
                </Button>
              </form>
            );
          })}
        </div>
        {MODE_HAS_SIDEBAR[switchingTo ?? modeNow] ? (
          <div className="space-y-2 border-t border-line pt-3">
            <h3 className="text-base font-semibold">Beside the stream</h3>
            <div className="flex flex-wrap gap-2">
              {SIDEBARS.map((sidebar) => (
                <form key={sidebar} action={setSidebarAction}>
                  <input type="hidden" name="roomId" value={room.id} />
                  <input type="hidden" name="sidebar" value={sidebar} />
                  <Button type="submit" variant={room.sidebar === sidebar ? "primary" : "secondary"} disabled={room.sidebar === sidebar} aria-pressed={room.sidebar === sidebar}>
                    {SIDEBAR_LABELS[sidebar]}
                  </Button>
                </form>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Calls-to-action</h3>
          <Link href={`/rooms/${room.id}/ctas`} className="text-sm text-accent hover:underline">
            Add or edit
          </Link>
        </div>
        {folders.length ? (
          <nav aria-label="CTA folders" className="flex flex-wrap gap-2">
            {[{ id: "all", name: "All" }, ...folders, { id: "none", name: "No folder" }].map((f) => (
              <Link
                key={f.id}
                href={`/rooms/${room.id}/live${f.id === "all" ? "" : `?folder=${f.id}`}`}
                aria-current={view === f.id ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${view === f.id ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:bg-canvas"}`}
              >
                {f.name}
              </Link>
            ))}
          </nav>
        ) : null}
        {ctas.length === 0 ? <p className="text-sm text-muted">None yet.</p> : null}
        {currentFolder ? (
          <form action={showCtasAction} className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3">
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="folderId" value={currentFolder.id} />
            <input type="hidden" name="view" value={view} />
            <span className="mr-auto text-sm font-semibold [overflow-wrap:anywhere]">Whole folder &quot;{currentFolder.name}&quot;</span>
            <Button type="submit" name="show" value="yes" size="sm">
              Fire whole folder
            </Button>
            <Button type="submit" name="show" value="no" size="sm" variant="secondary">
              Hide whole folder
            </Button>
          </form>
        ) : null}
        {shown.length ? (
          <form action={showCtasAction} className="space-y-2">
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="view" value={view} />
            <ul className="divide-y divide-line">
              {shown.map((cta) => {
                const onAir = ctaOnAir(cta);
                return (
                  <li key={cta.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                      <input type="checkbox" name="ctaIds" value={cta.id} className="h-5 w-5 shrink-0" aria-label={`Select ${cta.name}`} />
                      <span className="min-w-0">
                        <span className="block font-semibold [overflow-wrap:anywhere]">
                          {cta.name} <span className="text-xs font-normal text-muted">· {CTA_KIND_LABELS[cta.kind]}</span>
                        </span>
                        <span className="block text-xs text-muted">
                          Shows {ctaWhen({ ...cta, triggerAt: cta.triggerAt ? formatZoned(new Date(cta.triggerAt), zone) : null })} ·{" "}
                          <span className={onAir ? "font-semibold text-[#067647]" : ""}>{onAir ? (cta.trigger === "MANUAL" ? "On screen" : "Armed") : cta.trigger === "MANUAL" ? "Hidden" : "Switched off"}</span>
                        </span>
                      </span>
                    </label>
                    <Button type="submit" name="single" value={`${cta.id}:${onAir ? "no" : "yes"}`} size="sm" variant={onAir ? "secondary" : "primary"}>
                      {onAir ? "Hide" : cta.trigger === "MANUAL" ? "Fire now" : "Switch on"}
                    </Button>
                  </li>
                );
              })}
            </ul>
            {shown.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <Button type="submit" name="show" value="yes">
                  Fire selected
                </Button>
                <Button type="submit" name="show" value="no" variant="secondary">
                  Hide selected
                </Button>
                <p className="text-xs text-muted">Fired together, viewers see them at the same moment. A room shows one of each kind at a time (the first in order).</p>
              </div>
            ) : null}
          </form>
        ) : ctas.length ? (
          <p className="text-sm text-muted">No calls-to-action in this folder.</p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Private questions</h3>
          <div className="flex gap-3 text-sm">
            <Link href={`/rooms/${room.id}/live`} className={showDone ? "text-accent hover:underline" : "font-semibold text-ink"}>
              New
            </Link>
            <Link href={`/rooms/${room.id}/live?questions=done`} className={showDone ? "font-semibold text-ink" : "text-accent hover:underline"}>
              Answered
            </Link>
          </div>
        </div>
        <p className="text-xs text-muted">Only staff see these. A viewer sees only their own question.</p>
        {questions.length === 0 ? <p className="text-sm text-muted">{showDone ? "No answered questions." : "No new questions."}</p> : null}
        <ul className="divide-y divide-line">
          {questions.map((q) => (
            <li key={q.id} className="space-y-2 py-3">
              <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{q.body}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  {q.viewerKey.startsWith("m:") ? "Member" : "Sign-up"} · {formatZoned(new Date(q.createdAt), zone)}
                </span>
                <div className="flex gap-2">
                  {(showDone ? (["NEW", "ARCHIVED"] as const) : (["ANSWERED", "ARCHIVED"] as const)).map((status) => (
                    <form key={status} action={questionStatusAction}>
                      <input type="hidden" name="roomId" value={room.id} />
                      <input type="hidden" name="questionId" value={q.id} />
                      <input type="hidden" name="status" value={status} />
                      <input type="hidden" name="from" value={showDone ? "ANSWERED" : "NEW"} />
                      <Button type="submit" size="sm" variant={status === "ANSWERED" ? "primary" : "secondary"}>
                        {status === "ANSWERED" ? "Answered" : status === "NEW" ? "Back to new" : "Archive"}
                      </Button>
                    </form>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold">Chat</h3>
        {channels.length ? (
          <form action={hostPostAction} className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr_auto] sm:items-end">
            <input type="hidden" name="roomId" value={room.id} />
            <div className="space-y-1.5">
              <Label htmlFor="hp-channel">Channel</Label>
              <select id="hp-channel" name="channelId" className="pc-control w-full" defaultValue={channels[0]?.id}>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.staffOnly ? " (staff only)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hp-name">Post as</Label>
              <Input id="hp-name" name="name" maxLength={60} defaultValue={room.hostName || "Host"} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hp-body">Message</Label>
              <Input id="hp-body" name="body" required maxLength={500} placeholder="Welcome in, everyone!" />
            </div>
            <Button type="submit">Post as host</Button>
          </form>
        ) : (
          <p className="text-sm text-muted">The room&apos;s chat starts the first time it opens. Channels are on the Chat tab.</p>
        )}
        <p className="text-xs text-muted">Newest first. Hiding a message removes it for every viewer; you can restore it.</p>
        {messages.length === 0 ? <p className="text-sm text-muted">No chat messages yet.</p> : null}
        <ul className="divide-y divide-line">
          {messages.map((m) => (
            <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className={`text-sm [overflow-wrap:anywhere] ${m.hidden ? "text-muted line-through" : ""}`}>
                  <span className="font-semibold">{m.name}</span>
                  {m.staff ? <span className="ml-1 rounded bg-canvas px-1.5 py-0.5 text-xs">Staff</span> : null} {m.body}
                </p>
                <p className="text-xs text-muted">
                  {channelName.get(m.channelId) ?? "Channel"} · {formatZoned(new Date(m.createdAt), zone)}
                  {m.hidden ? " · hidden" : ""}
                </p>
              </div>
              <form action={setMessageHiddenAction}>
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="messageId" value={m.id} />
                <input type="hidden" name="hidden" value={m.hidden ? "no" : "yes"} />
                <Button type="submit" size="sm" variant={m.hidden ? "secondary" : "danger"}>
                  {m.hidden ? "Restore" : "Hide"}
                </Button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
