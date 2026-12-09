import { Button, Input, Label } from "@pubcommand/ui";
import { staffRoomHref } from "@/features/live-rooms-sso/token";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import type { RemoteRoom } from "@/features/rooms/client";
import { Denied, Flash } from "@/components/ui";
import {
  saveRoomTopBarAction,
  updateRoomAction,
  uploadRecordingAction,
} from "@/features/rooms/actions";
import { FormSwitches } from "@/features/rooms/form-switches";
import { QUESTION_TEXT_MAX, QUESTION_TITLE_DEFAULT, QUESTION_TITLE_MAX } from "../../../../../../../../../modules/rooms/badges";
import { TopBarFields } from "@/features/rooms/top-bar-form";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { UnsavedGuard } from "@/features/rooms/unsaved-guard";
import { ResourcesForm } from "@/features/rooms/resources-form";
import { ScheduleForm } from "@/features/rooms/schedule-form";
import {
  apiErrorMessage,
  brandRoom,
  brandThemes,
  roomEventOptions,
  roomsZone,
} from "@/features/rooms/server";
import {
  ApiProblem,
  RoomTypeBadge,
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
  TOP_BAR_MODE_LABELS,
  TOP_BAR_MODES,
  topBarModeOf,
  topBarOf,
  type RoomMode,
} from "../../../../../../../../../modules/rooms/rooms";

const ROOM_FORM = "room-settings";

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
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let data;
  try {
    const room = await brandRoom(api, roomId, ctx.brand.id);
    const { mode, switchingTo } = roomModeNow(room);
    const target = switchingTo ?? mode;
    const [streams, zone, report, themes] = await Promise.all([
      api.listStreams(ctx.brand.id),
      roomsZone(ctx.resolved.id),
      api.report(roomId),
      brandThemes(api, ctx.brand.id),
    ]);
    const [events, sessions] = await Promise.all([
      // Every room shows Before the show (for its own mode, or under "Settings for other modes").
      roomEventOptions(
        ctx.resolved.id,
        ctx.brand.id,
        zone,
        room.calendarEventRef ?? null,
      ),
      // null while Webinar Rooms runs a build without the sessions list.
      target === "EVERGREEN"
        ? api.sessions(roomId, 5).catch(() => null)
        : Promise.resolve(null),
    ]);
    data = { room, streams, zone, report, target, events, sessions, themes };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, streams, zone, report, target, events, sessions, themes } = data;
  const { switchingTo } = roomModeNow(room);
  const liveNow = MODE_HAS_LIVE_VIDEO[target];
  const sidebarNow = MODE_HAS_SIDEBAR[target];
  const chatNow = target === "COMMUNITY" || target === "LIVE_CHAT";
  const url = roomUrl(roomsOrigin, room.slug);
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <UnsavedGuard />
      <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
            {room.title}
          </h2>
          <StatusBadge status={room.status} />
          <RoomTypeBadge room={room} zone={zone} />
        </div>
        <a
          href={staffRoomHref(url)}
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
          Settings for other modes are at the bottom, under &quot;Settings for
          other modes&quot;: set them up before you switch.
        </p>
      </div>

      <form
        id={ROOM_FORM}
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
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="questionsEnabled"
              defaultChecked={room.questionsEnabled}
              className="h-4 w-4"
            />
            Viewers can send questions
          </label>
          <div className="grid gap-4 rounded-lg bg-canvas p-3 sm:grid-cols-2">
            <p className="text-xs text-muted sm:col-span-2">The question box viewers type into.</p>
            <div className="space-y-1.5">
              <Label htmlFor="s-qtitle">Question box title</Label>
              <Input
                id="s-qtitle"
                name="questionTitle"
                maxLength={QUESTION_TITLE_MAX}
                placeholder={QUESTION_TITLE_DEFAULT}
                defaultValue={room.questionTitle ?? ""}
              />
              <p className="text-xs text-muted">Empty shows &quot;{QUESTION_TITLE_DEFAULT}&quot;.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-qtext">Line under the title</Label>
              <Input
                id="s-qtext"
                name="questionText"
                maxLength={QUESTION_TEXT_MAX}
                placeholder="Our team answers during the show."
                defaultValue={room.questionText ?? ""}
              />
              <p className="text-xs text-muted">Empty shows no line.</p>
            </div>
          </div>
          <ThemeField room={room} themes={themes} />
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

        {liveNow ? (
          <fieldset
            disabled={disabled}
            className="space-y-4 border-t border-line pt-4"
          >
            <h3 className="text-base font-semibold">Live video</h3>
            <LiveVideoFields room={room} streams={streams} />
          </fieldset>
        ) : null}
        {sidebarNow ? (
          <fieldset
            disabled={disabled}
            className="space-y-1.5 border-t border-line pt-4"
          >
            <h3 className="text-base font-semibold">
              <label htmlFor="s-sidebar">Beside the video</label>
            </h3>
            <SidebarField room={room} mode={target} />
          </fieldset>
        ) : null}
        {chatNow ? <ChatPointer roomId={room.id} /> : null}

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

      <RoomTopBarForm room={room} disabled={disabled} />

      {liveNow ? (
        <ScheduleForm
          room={room}
          section="live"
          shared
          zone={zone}
          events={events}
          sessions={null}
          disabled={disabled}
        />
      ) : null}
      {target === "EVERGREEN" ? (
        <>
          <ScheduleForm
            room={room}
            section="evergreen"
            shared
            zone={zone}
            events={[]}
            sessions={sessions}
            disabled={disabled}
          />
          {disabled ? null : <UploadRecording roomId={room.id} />}
        </>
      ) : null}

      <ResourcesForm room={room} mode={target} disabled={disabled} />

      <details className="max-w-3xl rounded-xl border border-dashed border-line bg-canvas p-3 sm:p-4">
        <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-muted">
          Settings for other modes
        </summary>
        <p className="mt-1 text-xs text-muted">
          Not in use while this room is {MODE_LABELS[target]}. They stay saved,
          and you can change them now to get ready before switching modes.
        </p>
        <div className="mt-3 space-y-4">
          {liveNow ? null : (
            <OtherMode
              title="Live video"
              usedIn="Live + chat and Live only"
              now={MODE_LABELS[target]}
            >
              <fieldset
                disabled={disabled}
                className="min-w-0 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5"
              >
                <LiveVideoFields
                  room={room}
                  streams={streams}
                  form={ROOM_FORM}
                />
                {disabled ? null : (
                  <Button type="submit" form={ROOM_FORM} variant="secondary">
                    Save room
                  </Button>
                )}
              </fieldset>
              <ScheduleForm
                room={room}
                section="live"
                shared={target === "COMMUNITY"}
                zone={zone}
                events={events}
                sessions={null}
                disabled={disabled}
              />
            </OtherMode>
          )}
          {target === "EVERGREEN" ? null : (
            <OtherMode
              title="Recording and schedule"
              usedIn="Evergreen"
              now={MODE_LABELS[target]}
            >
              <ScheduleForm
                room={room}
                section="evergreen"
                shared={false}
                zone={zone}
                events={[]}
                sessions={null}
                disabled={disabled}
              />
              {disabled ? null : <UploadRecording roomId={room.id} />}
            </OtherMode>
          )}
          {sidebarNow ? null : (
            <OtherMode
              title="Beside the video"
              usedIn="Live + chat and Evergreen"
              now={MODE_LABELS[target]}
            >
              <fieldset
                disabled={disabled}
                className="min-w-0 space-y-2 rounded-xl border border-line bg-white p-4 sm:p-5"
              >
                <label htmlFor="s-sidebar" className="text-sm font-medium">
                  Beside the video
                </label>
                <SidebarField room={room} mode={null} form={ROOM_FORM} />
                {disabled ? null : (
                  <Button type="submit" form={ROOM_FORM} variant="secondary">
                    Save room
                  </Button>
                )}
              </fieldset>
            </OtherMode>
          )}
          {chatNow ? null : (
            <OtherMode
              title="Chat channels"
              usedIn="Community and Live + chat"
              now={MODE_LABELS[target]}
            >
              <ChatPointer roomId={room.id} />
            </OtherMode>
          )}
        </div>
      </details>
    </div>
  );
}

/** General → Theme: which of the brand's themes the room uses (Live Rooms → Themes makes more). */
function ThemeField({ room, themes }: { room: RemoteRoom; themes: { id: string; name: string }[] }) {
  const sorted = [...themes].sort((a, b) => a.name.localeCompare(b.name));
  const current = sorted.some((t) => t.id === room.themeId);
  return (
    <div className="space-y-1.5">
      <Label htmlFor="s-theme">Theme</Label>
      <select id="s-theme" name="themeId" className="pc-control w-full" defaultValue={room.themeId}>
        {current ? null : <option value={room.themeId}>Its own look (not in Themes yet)</option>}
        {sorted.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted">
        The room&apos;s logo, colours, background and fonts. Change the look on{" "}
        <Link href={`/rooms/${room.id}/theme`} className="text-accent hover:underline">
          Branding
        </Link>
        ; make or copy looks in{" "}
        <Link href="/rooms/themes" className="text-accent hover:underline">
          Themes
        </Link>
        .
      </p>
    </div>
  );
}

/** One section in "Settings for other modes": muted, and says which modes use it. */
function OtherMode({
  title,
  usedIn,
  now,
  children,
}: {
  title: string;
  usedIn: string;
  now: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-muted">
        {title}: used in {usedIn} (this room is {now} now)
      </h3>
      {children}
    </section>
  );
}

/** Stream, video source and link, video size. `form` ties the fields to the room form when they sit outside it. */
function LiveVideoFields({
  room,
  streams,
  form,
}: {
  room: RemoteRoom;
  streams: { id: string; name: string }[];
  form?: string;
}) {
  return (
    <>
      <div className="space-y-1.5 sm:w-1/2">
        <Label htmlFor="s-stream">Stream</Label>
        <select
          id="s-stream"
          name="streamId"
          form={form}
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
              form={form}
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
            form={form}
            type="url"
            maxLength={500}
            placeholder="https://www.youtube.com/watch?v=…"
            defaultValue={room.embedUrl ?? ""}
          />
          <p className="text-xs text-muted">
            Used when the video comes from a link. Other sites are refused.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="s-width">Video size (px wide)</Label>
          <Input
            id="s-width"
            name="videoWidth"
            form={form}
            type="number"
            inputMode="numeric"
            min={VIDEO_WIDTH.min}
            max={VIDEO_WIDTH.max}
            step={10}
            defaultValue={room.videoWidth ?? VIDEO_WIDTH.fallback}
            className="w-32"
          />
          <p className="text-xs text-muted">
            {VIDEO_WIDTH.min} to {VIDEO_WIDTH.max}. The video also shrinks to
            fit the screen.
          </p>
        </div>
      </div>
    </>
  );
}

/** Chat or the Q&A box. `mode` null = shown for another mode (both meanings of Chat). */
function SidebarField({
  room,
  mode,
  form,
}: {
  room: RemoteRoom;
  mode: RoomMode | null;
  form?: string;
}) {
  return (
    <>
      <select
        id="s-sidebar"
        name="sidebar"
        form={form}
        className="pc-control w-full sm:w-64"
        defaultValue={room.sidebar}
      >
        {SIDEBARS.map((s) => (
          <option key={s} value={s}>
            {mode
              ? sidebarLabel(mode, s)
              : s === "CHAT"
                ? "Chat (pre-loaded chat in Evergreen)"
                : sidebarLabel("LIVE_CHAT", s)}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted">
        {mode === "EVERGREEN"
          ? "Pre-loaded chat replays its messages at their times (Chat tab → script). The Q&A box takes private questions only staff see."
          : "Chat or the private Q&A box, never both. Questions are seen only by staff."}
      </p>
    </>
  );
}

function ChatPointer({ roomId }: { roomId: string }) {
  return (
    <p className="border-t border-line pt-4 text-sm text-muted">
      Chat channels and moderation are on the{" "}
      <Link
        href={`/rooms/${roomId}/chat`}
        className="text-accent hover:underline"
      >
        Chat
      </Link>{" "}
      tab.
    </p>
  );
}

function UploadRecording({ roomId }: { roomId: string }) {
  return (
    <form
      action={uploadRecordingAction}
      className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5"
    >
      <input type="hidden" name="roomId" value={roomId} />
      <h3 className="text-base font-semibold">Upload a recording</h3>
      <p className="text-xs text-muted">
        An MP4 up to {Math.round(ROOM_FILE_MAX_BYTES.video / 1024 / 1024)} MB,
        stored by PubCommand and set as this room&apos;s recording. Larger
        recordings: put them on a video host and paste the link in Recording and
        schedule.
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
  );
}

/** Settings → Top bar: the brand's header links (Branding → Top bar), this room's own, or none. */
function RoomTopBarForm({ room, disabled }: { room: RemoteRoom; disabled: boolean }) {
  const mode = topBarModeOf(room.topBarMode);
  return (
    <form
      id="top-bar"
      action={saveRoomTopBarAction}
      className="max-w-3xl scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5"
    >
      <input type="hidden" name="roomId" value={room.id} />
      <FormSwitches />
      <div>
        <h3 className="text-base font-semibold">Top bar</h3>
        <p className="text-xs text-muted">
          The links in this room&apos;s header, beside the logo. The brand&apos;s links are set on{" "}
          <Link href={`/rooms/${room.id}/theme#top-bar`} className="text-accent hover:underline">
            Branding → Top bar
          </Link>
          .
        </p>
      </div>
      <fieldset disabled={disabled} className="min-w-0 space-y-4">
        <div className="grid gap-2 sm:grid-cols-3">
          {TOP_BAR_MODES.map((m) => (
            <label
              key={m}
              className="flex min-h-20 cursor-pointer flex-col justify-center rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-[#eef2ff] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40"
            >
              <input type="radio" name="topBarMode" value={m} defaultChecked={mode === m} className="sr-only" />
              <span className="text-sm font-semibold">{TOP_BAR_MODE_LABELS[m][0]}</span>
              <span className="text-xs text-muted">{TOP_BAR_MODE_LABELS[m][1]}</span>
            </label>
          ))}
        </div>
        <fieldset data-when="topBarMode=own" className="min-w-0">
          <TopBarFields bar={topBarOf(room.topBar)} idPrefix="room-tb" profileMenu={false} />
        </fieldset>
      </fieldset>
      {disabled ? null : <Button type="submit">Save top bar</Button>}
    </form>
  );
}
