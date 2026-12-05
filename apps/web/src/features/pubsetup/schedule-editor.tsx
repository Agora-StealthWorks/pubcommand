"use client";

import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { useMemo, useState } from "react";
import { fmtDayFull, todayIn, weekday } from "../../../../../modules/editorial/dates";
import {
  HOLIDAY_LABELS,
  INDEFINITE,
  MAX_AHEAD_WEEKS,
  NTH_LABELS,
  TIME_ZONE_NAMES,
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  emptySchedule,
  nextSendDays,
  scheduleFromForm,
  type HolidayRule,
  type PublishingSchedule,
  type ScheduleKind,
} from "../../../../../modules/editorial/schedule";
import { ITEM_CATEGORY_NOUNS, ITEM_CATEGORY_PLURALS, type ItemCategory } from "../../../../../modules/editorial/categories";

const KINDS: readonly (readonly [Exclude<ScheduleKind, "none">, string, string])[] = [
  ["daily", "Every day", "Seven days a week, weekends included"],
  ["weekdays", "Daily on weekdays", "Monday to Friday"],
  ["weekly", "Weekly", "On the days you pick"],
  ["biweekly", "Every other week", "On the days you pick, every second week"],
  ["monthly", "Monthly", "A weekday or a date"],
  ["custom", "Custom", "Pick the dates yourself"],
];
const HOLIDAY_HINTS: Record<HolidayRule, string> = {
  skip: "No issue that day",
  next: "The issue goes out the next day the market is open",
  keep: "Holidays make no difference",
};

function card(selected: boolean) {
  return `flex min-h-11 cursor-pointer gap-3 rounded-lg border p-3 text-sm ${selected ? "border-accent bg-accent/5 ring-1 ring-accent" : "border-line bg-white hover:bg-canvas"}`;
}

/**
 * The publishing schedule editor (Publication Setup → a publication → Publishing schedule). Plain form
 * fields post to the server action; the preview of the next issues is computed here as you edit.
 */
export function ScheduleEditor({
  action,
  publicationId,
  name,
  initial,
  writerId,
  writers,
  legacyFrequency,
  cancelHref,
  footnote = "The schedule lives on this Publication Setup record. Its frequency word (shown on websites) follows it.",
  hidden = {},
  category = "issue",
}: {
  action: (formData: FormData) => void | Promise<void>;
  publicationId: string;
  name: string;
  initial: PublishingSchedule | null;
  writerId: string | null;
  writers: readonly { id: string; name: string }[];
  legacyFrequency: string | null;
  /** Where Cancel goes (default: the publication's Publication Setup page). */
  cancelHref?: string;
  /** The line beside Save. */
  footnote?: string;
  /** Extra hidden fields posted with the form (e.g. the brand on Settings → Calendar). */
  hidden?: Record<string, string>;
  /** Which of the publication's schedules this is (Issue, Update or Livestream). Only the Issue one has the usual writer. */
  category?: ItemCategory;
}) {
  const firstKind: ScheduleKind = category === "livestream" ? "weekly" : "weekdays";
  const start = initial ?? emptySchedule(firstKind);
  const [kind, setKind] = useState<ScheduleKind>(initial ? initial.kind : firstKind);
  const noun = ITEM_CATEGORY_NOUNS[category];
  const isIssue = category === "issue";
  const [days, setDays] = useState<number[]>(start.days.length ? start.days : [2]);
  const [monthlyMode, setMonthlyMode] = useState<"nth" | "day">(start.monthly?.mode ?? "nth");
  const [nth, setNth] = useState(start.monthly?.mode === "nth" ? start.monthly.nth : 1);
  const [monthWeekday, setMonthWeekday] = useState(start.monthly?.mode === "nth" ? start.monthly.weekday : 1);
  const [monthDay, setMonthDay] = useState(start.monthly?.mode === "day" ? start.monthly.day : 15);
  const [dates, setDates] = useState(start.dates.join("\n"));
  const [holidays, setHolidays] = useState<HolidayRule>(start.holidays);
  const [sendTime, setSendTime] = useState(start.sendTime ?? "");
  const [timeZone, setTimeZone] = useState(start.timeZone);
  // A number of weeks, or "indefinite" (no horizon).
  const [aheadWeeks, setAheadWeeks] = useState(start.aheadWeeks === null ? INDEFINITE : String(start.aheadWeeks));
  const [lastWeeks, setLastWeeks] = useState(start.aheadWeeks === null ? String(emptySchedule(start.kind).aheadWeeks ?? 2) : String(start.aheadWeeks));
  const indefinite = aheadWeeks === INDEFINITE;
  const [startsOn, setStartsOn] = useState(start.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(start.endsOn ?? "");

  const preview = useMemo(() => {
    const values: Record<string, string | string[]> = {
      kind,
      days: days.map(String),
      monthlyMode,
      nth: String(nth),
      monthWeekday: String(monthWeekday),
      monthDay: String(monthDay),
      dates,
      holidays,
      sendTime,
      timeZone,
      aheadWeeks,
      startsOn,
      endsOn,
    };
    const form = {
      get: (k: string) => {
        const v = values[k];
        return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
      },
      getAll: (k: string) => {
        const v = values[k];
        return Array.isArray(v) ? v : v === undefined ? [] : [v];
      },
    };
    const parsed = scheduleFromForm(form);
    if (!parsed.ok) return { error: parsed.error, days: [] as string[] };
    return { error: null, days: nextSendDays(parsed.schedule, todayIn(), 4) };
  }, [kind, days, monthlyMode, nth, monthWeekday, monthDay, dates, holidays, sendTime, timeZone, aheadWeeks, startsOn, endsOn]);

  // A new kind starts with its own holiday rule and plan-ahead weeks (Every day publishes anyway on holidays); going
  // back to the saved kind restores the saved values.
  const pickKind = (value: ScheduleKind) => {
    setKind(value);
    const base = initial && initial.kind === value ? initial : emptySchedule(value);
    setHolidays(base.holidays);
    setAheadWeeks(base.aheadWeeks === null ? INDEFINITE : String(base.aheadWeeks));
    if (base.aheadWeeks !== null) setLastWeeks(String(base.aheadWeeks));
  };

  const toggleDay = (d: number) => setDays((current) => (current.includes(d) ? current.filter((x) => x !== d) : [...current, d].sort((a, b) => a - b)));

  return (
    <form action={action} className="space-y-5 rounded-xl border border-line bg-white p-4">
      <input type="hidden" name="publicationId" value={publicationId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="category" value={category} />
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {isIssue && legacyFrequency && !initial ? (
        <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          The old frequency said <strong>&ldquo;{legacyFrequency}&rdquo;</strong>, which does not say which days. Pick the schedule below; the old text is kept in the notes.
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">How often</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {KINDS.map(([value, label, hint]) => (
                <label key={value} className={card(kind === value)}>
                  <input type="radio" name="kind-choice" className="mt-0.5" checked={kind === value} onChange={() => pickKind(value)} />
                  <span>
                    <span className="block font-semibold">{label}</span>
                    <span className="block text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm text-muted">
              <input type="radio" name="kind-choice" checked={kind === "none"} onChange={() => pickKind("none")} />
              {isIssue ? "No schedule (it sends when there is something to send, so the planner shows no slots)" : `Not scheduled (no ${noun} slots in the planner)`}
            </label>
          </fieldset>

          {kind === "weekly" || kind === "biweekly" ? (
            <fieldset className="rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-medium">{kind === "biweekly" ? "Sends every other week on" : "Sends on"}</legend>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <label key={d} className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md border px-3 text-sm font-medium ${days.includes(d) ? "border-accent bg-accent text-white" : "border-line bg-white hover:bg-canvas"}`}>
                    <input type="checkbox" name="days" value={d} checked={days.includes(d)} onChange={() => toggleDay(d)} className="sr-only" />
                    {WEEKDAY_SHORT[d]}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {kind === "monthly" ? (
            <fieldset className="space-y-3 rounded-lg border border-line p-3">
              <legend className="px-1 text-sm font-medium">Which day of the month</legend>
              <input type="hidden" name="monthlyMode" value={monthlyMode} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="inline-flex min-h-11 items-center gap-2">
                  <input type="radio" name="monthly-choice" checked={monthlyMode === "nth"} onChange={() => setMonthlyMode("nth")} />
                  On the
                </label>
                <select name="nth" value={nth} onChange={(e) => setNth(Number(e.target.value))} className="pc-control" aria-label="Which week" disabled={monthlyMode !== "nth"}>
                  {[1, 2, 3, 4, -1].map((n) => (
                    <option key={n} value={n}>
                      {NTH_LABELS[String(n)]}
                    </option>
                  ))}
                </select>
                <select name="monthWeekday" value={monthWeekday} onChange={(e) => setMonthWeekday(Number(e.target.value))} className="pc-control" aria-label="Weekday" disabled={monthlyMode !== "nth"}>
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <option key={d} value={d}>
                      {WEEKDAY_LONG[d]}
                    </option>
                  ))}
                </select>
                <span>of each month</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="inline-flex min-h-11 items-center gap-2">
                  <input type="radio" name="monthly-choice" checked={monthlyMode === "day"} onChange={() => setMonthlyMode("day")} />
                  On day
                </label>
                <input type="number" name="monthDay" min={1} max={31} value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))} className="pc-control w-20" aria-label="Day of the month" disabled={monthlyMode !== "day"} />
                <span>of each month (short months use their last day)</span>
              </div>
            </fieldset>
          ) : null}

          {kind === "custom" ? (
            <label className="block text-sm font-medium">
              Send dates
              <span className="block text-xs font-normal text-muted">One per line, as YYYY-MM-DD.</span>
              <textarea name="dates" rows={5} value={dates} onChange={(e) => setDates(e.target.value)} className="pc-control mt-1 w-full font-mono" />
            </label>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className="text-sm font-medium">Send time</span>
              <div className="mt-1 flex gap-2">
                <input type="time" name="sendTime" value={sendTime} onChange={(e) => setSendTime(e.target.value)} className="pc-control w-32" aria-label="Send time" />
                <select name="timeZone" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className="pc-control min-w-0 flex-1" aria-label="Time zone">
                  {Object.entries(TIME_ZONE_NAMES).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="text-sm font-medium">
              <span id="plan-ahead-label">Plan this far ahead</span>
              <span className="mt-1 flex items-center gap-2 font-normal">
                <input type="hidden" name="aheadWeeks" value={aheadWeeks} />
                <input
                  type="number"
                  min={1}
                  max={MAX_AHEAD_WEEKS}
                  value={indefinite ? "" : aheadWeeks}
                  disabled={indefinite}
                  onChange={(e) => {
                    setAheadWeeks(e.target.value);
                    setLastWeeks(e.target.value);
                  }}
                  className="pc-control w-20"
                  aria-label="Plan this far ahead, in weeks"
                />
                weeks
              </span>
              <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 font-normal">
                <input type="checkbox" checked={indefinite} onChange={(e) => setAheadWeeks(e.target.checked ? INDEFINITE : lastWeeks)} />
                Indefinite (always the next one)
              </label>
              <span className="block text-xs font-normal text-muted">{indefinite ? "The Planner shows one open slot, the next one. When it is filled, skipped or its date has passed, the next one appears. It never ends." : "Slots further out show as \u201cOpen later\u201d."}</span>
            </div>
            {isIssue ? (
              <label className="block text-sm font-medium">
                Usual writer
                <select name="writerId" defaultValue={writerId ?? ""} className="pc-control mt-1 w-full">
                  <option value="">Nobody in particular</option>
                  {writers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs font-normal text-muted">
                  Pre-filled when someone plans an issue, update or livestream. Writers are this brand&apos;s <Link href="/settings/publication-setup/editors" className="text-accent hover:underline">editors</Link>.
                </span>
              </label>
            ) : null}
            {kind === "biweekly" ? (
              <div>
                <span className="text-sm font-medium">First week starting</span>
                <div className="mt-1 flex items-center gap-2">
                  <input type="date" name="startsOn" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className="pc-control min-w-0 flex-1" aria-label="First week starting" />
                  <span className="text-sm text-muted">ends</span>
                  <input type="date" name="endsOn" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className="pc-control min-w-0 flex-1" aria-label="Ends on (optional)" />
                </div>
                <span className="mt-1 block text-xs text-muted">The week of this date sends, then every second week after it. Empty: this week.</span>
              </div>
            ) : (
              <div>
                <span className="text-sm font-medium">Starts / ends (optional)</span>
                <div className="mt-1 flex items-center gap-2">
                  <input type="date" name="startsOn" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className="pc-control min-w-0 flex-1" aria-label="Starts on" />
                  <span className="text-sm text-muted">to</span>
                  <input type="date" name="endsOn" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className="pc-control min-w-0 flex-1" aria-label="Ends on" />
                </div>
              </div>
            )}
          </div>
          {kind !== "none" ? (
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm">
              <input type="checkbox" name="addToCalendar" value="on" defaultChecked={start.addToCalendar} className="mt-0.5" />
              <span>
                <span className="block font-semibold">Add to Calendar</span>
                <span className="block text-muted">
                  Put each {noun} on the Calendar (and synced Outlook or Google calendars) up to the plan-ahead weeks, or just the next one when Indefinite. Changing the schedule moves the ones nobody has edited yet; edited ones are kept.
                </span>
              </span>
            </label>
          ) : null}
          <label className="block text-sm font-medium">
            Notes
            <textarea name="note" rows={2} maxLength={500} defaultValue={start.note ?? (initial || !isIssue ? "" : (legacyFrequency ?? ""))} className="pc-control mt-1 w-full" placeholder={isIssue ? "e.g. Extra recap on Tuesdays at 3:30 p.m." : "Optional"} />
          </label>
        </div>

        <div className="min-w-0 space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">On a market holiday</legend>
            <div className="space-y-2">
              {(Object.keys(HOLIDAY_LABELS) as HolidayRule[]).map((rule) => (
                <label key={rule} className={card(holidays === rule)}>
                  <input type="radio" name="holidays" value={rule} checked={holidays === rule} onChange={() => setHolidays(rule)} className="mt-0.5" />
                  <span>
                    <span className="block font-semibold">{HOLIDAY_LABELS[rule]}</span>
                    <span className="block text-muted">{HOLIDAY_HINTS[rule]}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Market holidays follow the NYSE calendar (New Year&apos;s Day, Martin Luther King Jr. Day, Good Friday, Thanksgiving…).</p>
          </fieldset>
          <section className="rounded-lg border border-line p-3" aria-live="polite">
            <h3 className="text-sm font-semibold">Next {ITEM_CATEGORY_PLURALS[category].toLowerCase()}</h3>
            {kind === "none" ? (
              <p className="mt-1 text-sm text-muted">{isIssue ? "No schedule" : "Not scheduled"}: the planner shows no open {noun} slots for {name}.</p>
            ) : preview.error ? (
              <p className="mt-1 text-sm text-[#b42318]">{preview.error}</p>
            ) : preview.days.length ? (
              <ul className="mt-1 list-disc pl-5 text-sm">
                {preview.days.map((d) => (
                  <li key={d}>
                    {WEEKDAY_SHORT[weekday(d)]}, {fmtDayFull(d)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted">No sends in the next year.</p>
            )}
            <p className="mt-2 text-xs text-muted">These appear as open slots in Calendar → Planner.</p>
          </section>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-muted">{footnote}</p>
        <div className="flex gap-2">
          <Link href={cancelHref ?? `/settings/publication-setup/publications/${publicationId}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
            Cancel
          </Link>
          <Button type="submit">Save schedule</Button>
        </div>
      </div>
    </form>
  );
}
