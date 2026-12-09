import { Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import {
  updateRoomAction,
  uploadRecordingAction,
} from "@/features/rooms/actions";
import { roomsPage } from "@/features/rooms/guard";
import { ResourcesForm } from "@/features/rooms/resources-form";
import { ScheduleForm } from "@/features/rooms/schedule-form";
import {
  apiErrorMessage,
  brandRoom,
  roomEventOptions,
  roomsZone,
} from "@/features/rooms/server";
import {
  ApiProblem,
  ModeBadge,
  NotConnected,
  StatusBadge,
} from "@/features/rooms/ui";
import {
  ROOM_FILE_MAX_BYTES,
  MODE_HAS_LIVE_VIDEO,
  MODE_HAS_SIDEBAR,
  MODE_LABELS,
  MODE_PLAYS,
  SIDEBARS,
  VIDEO_SOURCE_LABELS,
  VIDEO_SOURCES,
  VIDEO_WIDTH,
  roomModeNow,
  roomUrl,
  sidebarLabel,
} from "../../../../../../../../../modules/rooms/rooms";

export default async function RoomSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; roomId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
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
    const target = switchingTo ?? mode;
    const [streams, zone, report] = await Promise.all([
      api.listStreams(ctx.brand.id),
      roomsZone(ctx.resolved.id),
      api.report(roomId),
    ]);
    const [events, sessions] = await Promise.all([
      target === "LIVE_CHAT" || target === "LIVE_ONLY"
        ? roomEventOptions(
            ctx.resolved.id,
            ctx.brand.id,
            zone,
            room.calendarEventRef ?? null,
          )
        : Promise.resolve([]),
      // null while Webinar Rooms runs a build without the sessions list.
      target === "EVERGREEN"
        ? api.sessions(roomId, 5).catch(() => null)
        : Promise.resolve(null),
    ]);
    data = { room, streams, zone, report, target, events, sessions };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, streams, zone, report, target, events, sessions } = data;
  const { switchingTo } = roomModeNow(room);
  const url = roomUrl(api.config.publicUrl, room.slug);
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
            {room.title}
          </h2>
          <StatusBadge status={room.status} />
          <ModeBadge
            mode={roomModeNow(room).mode}
            pending={roomModeNow(room).switchingTo}
          />
        </div>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="mt-1 block break-all text-sm text-accent hover:underline"
        >
          {url}
        </a>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {[
            // "—" while Webinar Rooms runs a build older than the stats report.
            ["Watching now", report.watchingNow ?? "—"],
            ["Viewers", report.viewers ?? "—"],
            ["Paid members", report.paidMembers ?? "—"],
            ["Avg. minutes", report.avgWatchMinutes ?? "—"],
            ["Offer clicks", report.ctaClicks ?? "—"],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-lg bg-canvas p-3">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {access.can.manage ? (
          <Link
            href={`/rooms/${room.id}/stats`}
            className="mt-3 inline-block text-sm text-accent hover:underline"
          >
            All stats
          </Link>
        ) : null}
      </div>

      <div className="max-w-3xl rounded-xl border border-accent/30 bg-[#eef2ff] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm font-semibold">
            Mode: {MODE_LABELS[target]}
            {switchingTo ? " (switching now)" : ""}
          </p>
          {access.can.live ? (
            <Link
              href={`/rooms/${room.id}/live`}
              className="text-sm text-accent hover:underline"
            >
              Change mode
            </Link>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-muted">{MODE_PLAYS[target]}</p>
        <p className="mt-1 text-xs text-muted">
          Settings for other modes are hidden here and kept as they are.
        </p>
      </div>

      <form
        action={updateRoomAction}
        className="max-w-3xl space-y-5 rounded-xl border border-line bg-white p-4 sm:p-5"
      >
        <input type="hidden" name="roomId" value={room.id} />
        <fieldset disabled={disabled} className="space-y-4">
          <h3 className="text-base font-semibold">General</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="s-title">Title</Label>
              <Input
                id="s-title"
                name="title"
                required
                maxLength={200}
                defaultValue={room.title}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-slug">Link name</Label>
              <Input
                id="s-slug"
                name="slug"
                required
                maxLength={80}
                pattern="[a-z0-9\-]{2,80}"
                defaultValue={room.slug}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-subtitle">Subtitle</Label>
              <Input
                id="s-subtitle"
                name="subtitle"
                maxLength={300}
                defaultValue={room.subtitle}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-host">Host</Label>
              <Input
                id="s-host"
                name="hostName"
                maxLength={120}
                defaultValue={room.hostName}
              />
            </div>
          </div>
          {MODE_HAS_SIDEBAR[target] ? (
            <div className="space-y-1.5 border-t border-line pt-4">
              <h3 className="text-base font-semibold">
                <label htmlFor="s-sidebar">Beside the video</label>
              </h3>
              <select
                id="s-sidebar"
                name="sidebar"
                className="pc-control w-full sm:w-64"
                defaultValue={room.sidebar}
              >
                {SIDEBARS.map((s) => (
                  <option key={s} value={s}>
                    {sidebarLabel(target, s)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted">
                {target === "EVERGREEN"
                  ? "Pre-loaded chat replays its messages at their times (Chat tab → script). The Q&A box takes private questions only staff see."
                  : "Chat or the private Q&A box, never both. Questions are seen only by staff."}
              </p>
            </div>
          ) : (
            // Live only and Community rooms have no sidebar; keep the stored choice.
            <input type="hidden" name="sidebar" value={room.sidebar} />
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="questionsEnabled"
              defaultChecked={room.questionsEnabled}
              className="h-4 w-4"
            />
            Viewers can send questions
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="s-offline">Message while offline</Label>
            <Input
              id="s-offline"
              name="offlineMessage"
              maxLength={500}
              defaultValue={room.offlineMessage}
            />
          </div>
        </fieldset>

        {MODE_HAS_LIVE_VIDEO[target] ? (
          <fieldset
            disabled={disabled}
            className="space-y-4 border-t border-line pt-4"
          >
            <h3 className="text-base font-semibold">Live video</h3>
            <div className="space-y-1.5 sm:w-1/2">
              <Label htmlFor="s-stream">Stream</Label>
              <select
                id="s-stream"
                name="streamId"
                className="pc-control w-full"
                defaultValue={room.streamId ?? ""}
              >
                <option value="">No stream</option>
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              {VIDEO_SOURCES.map((source) => (
                <label
                  key={source}
                  className="flex min-h-11 items-center gap-2 text-sm"
                >
                  <input
                    type="radio"
                    name="videoSource"
                    value={source}
                    defaultChecked={(room.videoSource ?? "IVS") === source}
                    className="h-4 w-4"
                  />
                  {VIDEO_SOURCE_LABELS[source]}
                </label>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="s-embed">YouTube, Vimeo or Wistia link</Label>
                <Input
                  id="s-embed"
                  name="embedUrl"
                  type="url"
                  maxLength={500}
                  placeholder="https://www.youtube.com/watch?v=…"
                  defaultValue={room.embedUrl ?? ""}
                />
                <p className="text-xs text-muted">
                  Used when the video comes from a link. Other sites are
                  refused.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-width">Video size (px wide)</Label>
                <Input
                  id="s-width"
                  name="videoWidth"
                  type="number"
                  inputMode="numeric"
                  min={VIDEO_WIDTH.min}
                  max={VIDEO_WIDTH.max}
                  step={10}
                  defaultValue={room.videoWidth ?? VIDEO_WIDTH.fallback}
                  className="w-32"
                />
                <p className="text-xs text-muted">
                  {VIDEO_WIDTH.min} to {VIDEO_WIDTH.max}. The video also shrinks
                  to fit the screen.
                </p>
              </div>
            </div>
          </fieldset>
        ) : (
          // Evergreen and Community rooms don't play the live video: keep the saved choices.
          <>
            <input type="hidden" name="streamId" value={room.streamId ?? ""} />
            <input
              type="hidden"
              name="videoSource"
              value={room.videoSource ?? "IVS"}
            />
            <input type="hidden" name="embedUrl" value={room.embedUrl ?? ""} />
            <input
              type="hidden"
              name="videoWidth"
              value={room.videoWidth ?? VIDEO_WIDTH.fallback}
            />
          </>
        )}
        {target === "COMMUNITY" || target === "LIVE_CHAT" ? (
          <p className="border-t border-line pt-4 text-sm text-muted">
            Chat channels and moderation are on the{" "}
            <Link
              href={`/rooms/${room.id}/chat`}
              className="text-accent hover:underline"
            >
              Chat
            </Link>{" "}
            tab.
          </p>
        ) : null}

        <p className="border-t border-line pt-4 text-sm text-muted">
          Who gets in and the sign-up page are on the{" "}
          <Link
            href={`/rooms/${room.id}/entry`}
            className="text-accent hover:underline"
          >
            Entry
          </Link>{" "}
          tab; colors, logos and fonts are on{" "}
          <Link
            href={`/rooms/${room.id}/theme`}
            className="text-accent hover:underline"
          >
            Branding
          </Link>
          .
        </p>
        {disabled ? (
          <p className="text-sm text-muted">
            You can look but not change this room.
          </p>
        ) : (
          <Button type="submit">Save room</Button>
        )}
      </form>

      <ScheduleForm
        room={room}
        mode={target}
        zone={zone}
        events={events}
        sessions={sessions}
        disabled={disabled}
      />

      <ResourcesForm room={room} mode={target} disabled={disabled} />

      {disabled || target !== "EVERGREEN" ? null : (
        <form
          action={uploadRecordingAction}
          className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5"
        >
          <input type="hidden" name="roomId" value={room.id} />
          <h3 className="text-base font-semibold">Upload a recording</h3>
          <p className="text-xs text-muted">
            An MP4 up to {Math.round(ROOM_FILE_MAX_BYTES.video / 1024 / 1024)}{" "}
            MB, stored by PubCommand and set as this room&apos;s recording.
            Larger recordings: put them on a video host and paste the link in
            Recording and schedule.
          </p>
          <input
            type="file"
            name="recording"
            accept="video/mp4"
            required
            className="block w-full text-sm"
          />
          <Button type="submit" variant="secondary">
            Upload recording
          </Button>
        </form>
      )}
    </div>
  );
}
