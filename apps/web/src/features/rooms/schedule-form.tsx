import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import type { ReactNode } from "react";
import { formatZoned } from "../../../../../modules/miniblog/time";
import {
  EVERGREEN_EVERY,
  EVERGREEN_MIN_WAIT,
  WEEKDAYS,
  clockLabel,
  formatDuration,
} from "../../../../../modules/rooms/rooms";
import { saveScheduleAction } from "./actions";
import type { RemoteRoom } from "./client";
import { FormSwitches } from "./form-switches";
import type { RoomEventOption } from "./server";
import { isoToLocal } from "./server";

function Radio({
  name,
  value,
  checked,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-start gap-2 py-1 text-sm">
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={checked}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

function Check({
  name,
  checked,
  children,
  value,
}: {
  name: string;
  checked: boolean;
  children: ReactNode;
  value?: string;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={checked}
        className="h-4 w-4 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      {children}
    </div>
  );
}

/** A full-size picture while the room is off air; the countdown replaces it once it starts. */
function OffAirPicture({ room }: { room: RemoteRoom }) {
  return (
    <Part title="Off-air picture">
      <p className="text-xs text-muted">
        Shown full size while the room is off air. The countdown replaces it
        once the countdown starts.
      </p>
      {room.offlineImageUrl ? (
        <div className="flex flex-wrap items-center gap-3">
          <img
            src={room.offlineImageUrl}
            alt=""
            className="h-16 w-auto rounded border border-line"
          />
          <Check name="offlineImageRemove" checked={false}>
            Remove
          </Check>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="oa-file">
            {room.offlineImageUrl ? "Replace the picture" : "Upload a picture"}
          </Label>
          <input
            id="oa-file"
            type="file"
            name="offlineImageFile"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="block w-full text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="oa-link">Link when clicked (optional)</Label>
          <Input
            id="oa-link"
            name="offlineImageLink"
            type="url"
            maxLength={2000}
            placeholder="https://…"
            defaultValue={room.offlineImageLink ?? ""}
          />
        </div>
      </div>
    </Part>
  );
}

/** The countdown look, shared by live rooms (before Go live) and evergreen rooms (before a session). */
function CountdownLookFields({
  room,
  evergreen,
}: {
  room: RemoteRoom;
  evergreen: boolean;
}) {
  const style = room.countdownStyle ?? "TIMER";
  return (
    <Part title="Countdown look">
      <Radio name="countdownStyle" value="TIMER" checked={style === "TIMER"}>
        Countdown timer
      </Radio>
      <Radio name="countdownStyle" value="VIDEO" checked={style === "VIDEO"}>
        Countdown video (plays so it ends right at the start)
      </Radio>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cd-headline">Headline</Label>
          <Input
            id="cd-headline"
            name="countdownHeadline"
            maxLength={120}
            defaultValue={room.countdownHeadline ?? ""}
            placeholder={
              evergreen
                ? "Your session starts soon"
                : "The briefing starts soon"
            }
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="cd-text">Text</Label>
          <Textarea
            id="cd-text"
            name="countdownText"
            rows={2}
            maxLength={300}
            defaultValue={room.countdownText ?? ""}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="cd-lead">Show the countdown only in the last</label>
        <Input
          id="cd-lead"
          name="countdownLeadMinutes"
          type="number"
          min={1}
          max={10080}
          defaultValue={room.countdownLeadMinutes ?? ""}
          placeholder="any"
          className="w-24"
        />
        <span>minutes (blank = always)</span>
      </div>
      <Check
        name="countdownAddToCalendar"
        checked={room.countdownAddToCalendar ?? true}
      >
        Show &quot;Add to calendar&quot;
      </Check>
      <fieldset
        data-when="countdownStyle=VIDEO"
        hidden={style !== "VIDEO"}
        disabled={style !== "VIDEO"}
        className="min-w-0 space-y-2 rounded-lg bg-canvas p-3"
      >
        {room.countdownVideoUrl ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <a
              href={room.countdownVideoUrl}
              target="_blank"
              rel="noreferrer"
              className="break-all text-accent hover:underline"
            >
              Current countdown video
            </a>
            <Check name="countdownVideoRemove" checked={false}>
              Remove
            </Check>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="cd-video">
            {room.countdownVideoUrl
              ? "Replace the video (MP4)"
              : "Upload the video (MP4)"}
          </Label>
          <input
            id="cd-video"
            type="file"
            name="countdownVideoFile"
            accept="video/mp4"
            className="block w-full text-sm"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cd-len">Video length (m:ss)</Label>
            <Input
              id="cd-len"
              name="countdownVideoLength"
              maxLength={20}
              placeholder="5:00"
              defaultValue={formatDuration(room.countdownVideoSeconds)}
              className="w-32"
            />
          </div>
          <div className="space-y-1">
            <Radio
              name="countdownVideoLoop"
              value="once"
              checked={!room.countdownVideoLoop}
            >
              Play once, ending at the start time
            </Radio>
            <Radio
              name="countdownVideoLoop"
              value="loop"
              checked={Boolean(room.countdownVideoLoop)}
            >
              Loop until the start
            </Radio>
          </div>
        </div>
        {/* Only kept while the video look is in use; otherwise start ticked. */}
        <Check
          name="countdownTimerFirst"
          checked={
            style === "VIDEO" ? (room.countdownTimerFirst ?? true) : true
          }
        >
          Show the timer until the video starts
        </Check>
      </fieldset>
    </Part>
  );
}

function BeforeShow({
  room,
  events,
  zone,
  shared,
}: {
  room: RemoteRoom;
  events: RoomEventOption[];
  zone: string;
  shared: boolean;
}) {
  const source = room.countdownSource ?? (room.startsAt ? "MANUAL" : "NONE");
  return (
    <>
      <Part title="When does the show start?">
        <Radio
          name="countdownSource"
          value="CALENDAR"
          checked={source === "CALENDAR"}
        >
          From a Calendar event (its date and time are copied, and follow it if
          it moves)
        </Radio>
        <fieldset
          data-when="countdownSource=CALENDAR"
          hidden={source !== "CALENDAR"}
          disabled={source !== "CALENDAR"}
          className="min-w-0 space-y-1.5 pl-6"
        >
          <Label htmlFor="bs-event">Calendar event</Label>
          {events.length ? (
            <select
              id="bs-event"
              name="calendarEventRef"
              className="pc-control w-full"
              defaultValue={room.calendarEventRef ?? ""}
            >
              <option value="">Pick an event…</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ·{" "}
                  {e.startsAt
                    ? formatZoned(new Date(e.startsAt), zone, { weekday: true })
                    : "no start time yet"}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-sm text-muted">
              This brand has no upcoming Calendar events.
            </p>
          )}
        </fieldset>
        <Radio
          name="countdownSource"
          value="MANUAL"
          checked={source === "MANUAL"}
        >
          I&apos;ll set the time here
        </Radio>
        <fieldset
          data-when="countdownSource=MANUAL"
          hidden={source !== "MANUAL"}
          disabled={source !== "MANUAL"}
          className="min-w-0 space-y-1.5 pl-6"
        >
          <Label htmlFor="bs-starts">Starts ({zone})</Label>
          <Input
            id="bs-starts"
            name="startsAt"
            type="datetime-local"
            defaultValue={isoToLocal(room.startsAt, zone)}
            className="w-full sm:w-64"
          />
        </fieldset>
        <Radio name="countdownSource" value="NONE" checked={source === "NONE"}>
          No countdown (viewers see the offline message until you go live)
        </Radio>
      </Part>
      {shared ? <OffAirPicture room={room} /> : null}
      <fieldset
        data-when="countdownSource=CALENDAR|MANUAL"
        hidden={source === "NONE"}
        disabled={source === "NONE"}
        className="min-w-0 space-y-4"
      >
        {shared ? <CountdownLookFields room={room} evergreen={false} /> : null}
        <Part title="At the start time">
          <Radio name="autoGoLive" value="" checked={!room.autoGoLive}>
            Wait for me to press Go live
          </Radio>
          <Radio
            name="autoGoLive"
            value="on"
            checked={Boolean(room.autoGoLive)}
          >
            Go live on its own
          </Radio>
        </Part>
      </fieldset>
    </>
  );
}

function EvergreenSchedule({
  room,
  zone,
  sessions,
  shared,
}: {
  room: RemoteRoom;
  zone: string;
  sessions: string[] | null;
  shared: boolean;
}) {
  const plan = room.evergreenPlan;
  const type = plan?.type ?? "JIT";
  const after = plan?.afterEnd?.kind ?? "REPLAY";
  const hours = Boolean(plan?.activeFrom && plan?.activeTo);
  return (
    <>
      <Part title="Recording">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <div className="space-y-1.5">
            <Label htmlFor="eg-rec">Recording link (MP4 or HLS)</Label>
            <Input
              id="eg-rec"
              name="recordingUrl"
              type="url"
              maxLength={2000}
              placeholder="https://…/show.mp4"
              defaultValue={room.recordingUrl ?? ""}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eg-len">Length (h:mm:ss)</Label>
            <Input
              id="eg-len"
              name="recordingLength"
              maxLength={20}
              placeholder="1:02:30"
              defaultValue={formatDuration(room.recordingSeconds)}
            />
          </div>
        </div>
        <p className="text-xs text-muted">
          Or use &quot;Upload a recording&quot; below.
        </p>
      </Part>
      <Part title="Schedule">
        <Radio name="planType" value="JIT" checked={type === "JIT"}>
          Just in time (a session starts every few minutes)
        </Radio>
        <fieldset
          data-when="planType=JIT"
          hidden={type !== "JIT"}
          disabled={type !== "JIT"}
          className="min-w-0 space-y-2 pl-6"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="eg-every">Starts every</Label>
              <select
                id="eg-every"
                name="planEvery"
                className="pc-control w-full"
                defaultValue={String(plan?.everyMinutes ?? 30)}
              >
                {EVERGREEN_EVERY.map((m) => (
                  <option key={m} value={m}>
                    {m < 60
                      ? `${m} minutes`
                      : m === 60
                        ? "hour"
                        : `${m / 60} hours`}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eg-wait">Wait at least</Label>
              <select
                id="eg-wait"
                name="planMinWait"
                className="pc-control w-full"
                defaultValue={String(plan?.minWaitMinutes ?? 5)}
              >
                {EVERGREEN_MIN_WAIT.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? "No wait" : `${m} minutes`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Check name="planHours" value="between" checked={hours}>
            Only between certain hours
          </Check>
          <fieldset
            data-when="planHours=between"
            hidden={!hours}
            disabled={!hours}
            className="flex min-w-0 flex-wrap items-center gap-2 text-sm"
          >
            <Input
              aria-label="From"
              name="planFrom"
              maxLength={10}
              defaultValue={
                plan?.activeFrom ? clockLabel(plan.activeFrom) : "8:00 AM"
              }
              className="w-28"
            />
            and
            <Input
              aria-label="To"
              name="planTo"
              maxLength={10}
              defaultValue={
                plan?.activeTo ? clockLabel(plan.activeTo) : "10:00 PM"
              }
              className="w-28"
            />
          </fieldset>
        </fieldset>
        <Radio name="planType" value="WEEKLY" checked={type === "WEEKLY"}>
          Set schedule (days and times)
        </Radio>
        <fieldset
          data-when="planType=WEEKLY"
          hidden={type !== "WEEKLY"}
          disabled={type !== "WEEKLY"}
          className="min-w-0 space-y-2 pl-6"
        >
          <div className="flex flex-wrap gap-x-3">
            {WEEKDAYS.map((d, i) => (
              <Check
                key={d}
                name="planDays"
                value={String(i)}
                checked={plan?.days ? plan.days.includes(i) : i > 0 && i < 6}
              >
                {d}
              </Check>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eg-times">
              Times (up to 12, separated by commas)
            </Label>
            <Input
              id="eg-times"
              name="planTimes"
              maxLength={400}
              defaultValue={(plan?.times ?? ["12:00", "20:00"])
                .map(clockLabel)
                .join(", ")}
            />
          </div>
        </fieldset>
        <Radio name="planType" value="ONCE" checked={type === "ONCE"}>
          One time
        </Radio>
        <fieldset
          data-when="planType=ONCE"
          hidden={type !== "ONCE"}
          disabled={type !== "ONCE"}
          className="min-w-0 space-y-1.5 pl-6"
        >
          <Label htmlFor="eg-once">Date and time ({zone})</Label>
          <Input
            id="eg-once"
            name="planOnceAt"
            type="datetime-local"
            defaultValue={isoToLocal(plan?.onceAt ?? room.startsAt, zone)}
            className="w-full sm:w-64"
          />
        </fieldset>
        <div className="space-y-1.5 pt-2">
          <Label htmlFor="eg-zone">Times are in</Label>
          <select
            id="eg-zone"
            name="planZone"
            className="pc-control w-full sm:w-72"
            defaultValue={plan?.timeZone ?? "VIEWER"}
          >
            <option value="VIEWER">Each viewer&apos;s own time zone</option>
            <option value={zone}>{zone}</option>
            {plan?.timeZone &&
            plan.timeZone !== "VIEWER" &&
            plan.timeZone !== zone ? (
              <option value={plan.timeZone}>{plan.timeZone} (saved)</option>
            ) : null}
          </select>
        </div>
      </Part>
      <Part title="Options">
        <fieldset
          data-when="planType=JIT|WEEKLY"
          hidden={type === "ONCE"}
          disabled={type === "ONCE"}
          className="min-w-0 space-y-2"
        >
          <div className="space-y-1.5">
            <Label htmlFor="eg-choices">Sessions viewers can pick from</Label>
            <select
              id="eg-choices"
              name="planChoices"
              className="pc-control w-full sm:w-40"
              defaultValue={String(plan?.choices ?? 3)}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <Check name="planWatchNow" checked={plan?.watchNow ?? false}>
            Offer &quot;Watch now&quot; (start from the beginning straight away)
          </Check>
        </fieldset>
        <Check name="planLate" checked={(plan?.lateJoinMinutes ?? 15) > 0}>
          Let late arrivals in during the first
        </Check>
        <fieldset
          data-when="planLate=on"
          hidden={(plan?.lateJoinMinutes ?? 15) <= 0}
          disabled={(plan?.lateJoinMinutes ?? 15) <= 0}
          className="flex min-w-0 items-center gap-2 pl-6 text-sm"
        >
          <Input
            aria-label="Late arrival minutes"
            name="planLateMinutes"
            type="number"
            min={0}
            max={120}
            defaultValue={plan?.lateJoinMinutes || 15}
            className="w-20"
          />
          minutes
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor="eg-skip">Skip these dates (optional)</Label>
          <Input
            id="eg-skip"
            name="planBlackout"
            maxLength={1000}
            placeholder="2026-12-25, 2027-01-01"
            defaultValue={(plan?.blackoutDates ?? []).join(", ")}
          />
        </div>
      </Part>
      <Part title="After it ends">
        <Radio name="planAfter" value="REPLAY" checked={after === "REPLAY"}>
          Show the replay for
        </Radio>
        <fieldset
          data-when="planAfter=REPLAY"
          hidden={after !== "REPLAY"}
          disabled={after !== "REPLAY"}
          className="flex min-w-0 items-center gap-2 pl-6 text-sm"
        >
          <Input
            aria-label="Replay hours"
            name="planReplayHours"
            type="number"
            min={1}
            max={720}
            defaultValue={
              plan?.afterEnd?.kind === "REPLAY" ? plan.afterEnd.hours : 48
            }
            className="w-20"
          />
          hours
        </fieldset>
        <Radio name="planAfter" value="REDIRECT" checked={after === "REDIRECT"}>
          Send them to a page
        </Radio>
        <fieldset
          data-when="planAfter=REDIRECT"
          hidden={after !== "REDIRECT"}
          disabled={after !== "REDIRECT"}
          className="min-w-0 pl-6"
        >
          <Input
            aria-label="Page link"
            name="planRedirect"
            type="url"
            maxLength={2000}
            placeholder="https://…"
            defaultValue={
              plan?.afterEnd?.kind === "REDIRECT" ? plan.afterEnd.url : ""
            }
          />
        </fieldset>
        <Radio name="planAfter" value="NEXT" checked={after === "NEXT"}>
          Offer the next session
        </Radio>
        <Radio name="planAfter" value="END" checked={after === "END"}>
          Just end
        </Radio>
      </Part>
      {shared ? (
        <>
          <CountdownLookFields room={room} evergreen />
          <OffAirPicture room={room} />
        </>
      ) : null}
      {sessions ? (
        <Part title="Next sessions">
          {sessions.length ? (
            <ul className="text-sm">
              {sessions.map((s) => (
                <li key={s}>
                  {formatZoned(new Date(s), zone, { weekday: true })}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              No sessions coming up with the saved schedule.
            </p>
          )}
          <p className="text-xs text-muted">
            From the saved schedule, in {zone}. Save to update.
          </p>
        </Part>
      ) : null}
    </>
  );
}

/**
 * Room Settings: "Before the show" for live rooms, "Evergreen schedule" for evergreen rooms,
 * nothing for community rooms. `mode` is the room's mode now (or the one it is switching to).
 */
/**
 * The show schedule for one kind of mode: Before the show (live) or Recording and schedule
 * (Evergreen). `shared` = this form also holds the countdown look and off-air picture (they are
 * one setting for every mode, so only one form on the page shows them).
 */
export function ScheduleForm({
  room,
  section,
  shared,
  zone,
  events,
  sessions,
  disabled,
}: {
  room: RemoteRoom;
  section: "live" | "evergreen";
  shared: boolean;
  zone: string;
  events: RoomEventOption[];
  sessions: string[] | null;
  disabled: boolean;
}) {
  const evergreen = section === "evergreen";
  return (
    <form
      id={shared ? "schedule" : undefined}
      action={saveScheduleAction}
      className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5"
    >
      <FormSwitches />
      <input type="hidden" name="roomId" value={room.id} />
      <input type="hidden" name="section" value={section} />
      {shared ? <input type="hidden" name="shared" value="on" /> : null}
      <div>
        <h3 className="text-base font-semibold">
          {evergreen ? "Recording and schedule" : "Before the show"}
        </h3>
        <p className="text-xs text-muted">
          {evergreen
            ? "The recording, when it plays as if it were live, what viewers see while they wait, and what happens after it ends."
            : "Viewers who arrive early see a countdown instead of an empty room."}
        </p>
      </div>
      <fieldset disabled={disabled} className="min-w-0 space-y-4">
        {evergreen ? (
          <EvergreenSchedule
            room={room}
            zone={zone}
            sessions={sessions}
            shared={shared}
          />
        ) : (
          <BeforeShow room={room} events={events} zone={zone} shared={shared} />
        )}
      </fieldset>
      {shared ? null : (
        <p className="text-xs text-muted">
          The countdown look and off-air picture are shared by every mode: edit
          them in the current mode&apos;s section above.
        </p>
      )}
      {disabled ? null : (
        <Button type="submit">{evergreen ? "Save schedule" : "Save"}</Button>
      )}
    </form>
  );
}
