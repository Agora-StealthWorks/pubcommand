"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { addDays, fmtDay, fmtDayFull, fmtTime, weekday } from "../../../../../modules/editorial/dates";
import { RANGE_WEEKS, SLOT_STATUS_LABELS, TOPIC_TBD, weekStart, type Planner, type PlannerEntry } from "../../../../../modules/editorial/planner";
import { WEEKDAY_SHORT } from "../../../../../modules/editorial/schedule";
import { ITEM_CATEGORIES, ITEM_CATEGORY_BADGE, ITEM_CATEGORY_LABELS, ITEM_CATEGORY_NOUNS, type ItemCategory } from "../../../../../modules/editorial/categories";
import { contrastInk } from "../../../../../modules/editorial/stages";
import type { PlannerPubMeta } from "./planner";
import { planIssueAction, skipDateAction, skipReasonAction, undoSkipAction, type PlannerActionState } from "./planner-actions";

type Target = { publicationId: string | null; date: string; fromSlot: boolean; extra: boolean; category: ItemCategory };

function Chip({ code, color }: { code: string; color: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide" style={{ background: color, color: contrastInk(color) }}>
      {code}
    </span>
  );
}

const STATUS_STYLE: Record<string, { card: string; badge: string }> = {
  published: { card: "border-l-[#98a2b3] bg-[#f2f4f7] text-muted", badge: "text-[#344054]" },
  ready: { card: "border-l-[#079455] bg-white", badge: "bg-[#dcfae6] text-[#067647]" },
  assigned: { card: "border-l-accent bg-white", badge: "bg-[#e0eaff] text-[#1d4ed8]" },
  // A schedule item nobody has touched yet: on the Calendar, but still to plan (dashed, like an open slot).
  unplanned: { card: "border-dashed border-l-[#98a2b3] bg-white", badge: "bg-canvas text-muted" },
};

/**
 * Where "edit the schedule" links go: Settings → Calendar → Publishing schedules for people with Calendar settings,
 * else the publication's own schedule page in Publication Setup for its managers (people limited to one brand too).
 */
export type ScheduleLinks = "settings" | "pubsetup" | null;

/** The schedules list (no publication) or one publication's schedule editor. */
function scheduleHref(links: Exclude<ScheduleLinks, null>, brandId: string, publicationId?: string): string {
  if (links === "pubsetup") return publicationId ? `/settings/publication-setup/publications/${publicationId}/schedule` : "/settings/publication-setup";
  const params = new URLSearchParams({ brand: brandId, ...(publicationId ? { edit: publicationId } : {}) });
  return `/settings/calendar?${params.toString()}#${publicationId ? `sched-${publicationId}` : "schedules"}`;
}

const SCHEDULES_PLACE = { settings: "Settings → Calendar → Publishing schedules", pubsetup: "Settings → Publication Setup → the publication → Publishing schedule" } as const;

function dayLabel(day: string) {
  return `${WEEKDAY_SHORT[weekday(day)]} ${fmtDay(day)}`;
}

/** Calendar → Editorial Calendar (the planner): the open issue slots publishing schedules imply, the issues that fill them, and live events. */
export function PlannerBoard({
  planner,
  publications,
  writers,
  today,
  writable,
  scheduleLinks,
  brandId,
  from,
  to,
  weeks,
  filters,
}: {
  planner: Planner;
  publications: PlannerPubMeta[];
  writers: string[];
  today: string;
  writable: boolean;
  scheduleLinks: ScheduleLinks;
  brandId: string;
  from: string;
  to: string;
  weeks: number;
  filters: { pub: string; open: boolean; live: boolean };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [target, setTarget] = useState<Target | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const go = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") params.delete(k);
      else params.set(k, v);
    }
    router.push(`${pathname}?${params.toString()}`);
  };

  const rows = planner.rows.filter((r) => !filters.pub || r.publication.code === filters.pub);
  // "Only unplanned": open slots and schedule items nobody has touched yet, not past.
  const visible = (entries: PlannerEntry[] | undefined) =>
    (entries ?? []).filter((e) => !filters.open || ((e.kind === "open" || (e.kind === "issue" && e.status === "unplanned")) && !e.past));
  const weekStarts: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 7)) weekStarts.push(d);
  const c = planner.counts;
  const pubById = new Map(publications.map((p) => [p.id, p]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 className="text-lg font-semibold">Editorial Calendar</h2>
          <p className="text-sm text-muted">
            Every issue your publications are due to send, from their publishing schedules, before anyone has planned them. Click an open slot to plan it; it becomes a real issue on the calendar.
          </p>
        </div>
        {writable ? (
          <button type="button" onClick={() => setTarget({ publicationId: filters.pub ? (publications.find((p) => p.code === filters.pub)?.id ?? null) : null, date: today, fromSlot: false, extra: false, category: "issue" })} className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white">
            + Plan an item
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 text-sm">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => go({ from: addDays(from, -7 * weeks) })} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line bg-white font-semibold" aria-label="Earlier">
            ‹
          </button>
          <select value={weeks} onChange={(e) => go({ weeks: e.target.value })} className="pc-control" aria-label="How many weeks">
            {RANGE_WEEKS.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "1 week" : `${n} weeks`}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => go({ from: addDays(from, 7 * weeks) })} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line bg-white font-semibold" aria-label="Later">
            ›
          </button>
        </div>
        <span className="text-muted">
          {fmtDay(from)} – {fmtDayFull(to)}
        </span>
        {from !== weekStart(today) ? (
          <button type="button" onClick={() => go({ from: null })} className="inline-flex min-h-11 items-center rounded-md px-2 font-medium text-accent hover:underline">
            This week
          </button>
        ) : null}
        <select value={filters.pub} onChange={(e) => go({ pub: e.target.value })} className="pc-control" aria-label="Publication">
          <option value="">Publication: all</option>
          {publications.map((p) => (
            <option key={p.id} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={filters.open} onChange={(e) => go({ open: e.target.checked ? "1" : null })} />
          Only unplanned
        </label>
        <label className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={filters.live} onChange={(e) => go({ live: e.target.checked ? null : "0" })} />
          Live events
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Count n={c.unplanned} label="unplanned" dot="border border-dashed border-[#98a2b3]" />
        <button type="button" onClick={() => setSummaryOpen((v) => !v)} aria-expanded={summaryOpen} className="inline-flex min-h-9 items-center rounded-full px-3 font-medium text-accent hover:bg-canvas">
          {summaryOpen ? "Hide summary" : "Summary"}
        </button>
      </div>
      {summaryOpen ? (
      <div className="flex flex-wrap gap-2 text-sm">
        <Count n={c.slots} label="slots" />
        <Count n={c.assigned} label="assigned" dot="bg-accent" />
        <Count n={c.ready} label="ready" dot="bg-[#079455]" />
        <Count n={c.published} label="published" dot="bg-[#98a2b3]" />
        {c.holidaySkipped ? <Count n={c.holidaySkipped} label="skipped for a holiday" dot="bg-[#fdb022]" /> : null}
        {c.skipped ? <Count n={c.skipped} label="skipped" dot="bg-[#fec84b]" /> : null}
        {c.extra ? <Count n={c.extra} label="extra items on a day" dot="bg-[#f79009]" /> : null}
        {filters.live ? <Count n={c.liveEvents} label="live events" dot="bg-[#0e9384]" /> : null}
      </div>
      ) : null}

      {planner.dueSoon.length && !filters.pub ? (
        <p className="rounded-lg border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          <strong>Next 7 days:</strong> {planner.dueSoon.reduce((n, d) => n + d.dates.length, 0)} slots still need to be planned:{" "}
          {planner.dueSoon.map((d) => `${d.dates.length} ${d.publication.name}`).join(" · ")}.{" "}
          {!filters.open ? (
            <button type="button" onClick={() => go({ open: "1" })} className="font-semibold underline">
              Show only open slots
            </button>
          ) : null}
        </p>
      ) : null}

      {!publications.some((p) => ITEM_CATEGORIES.some((cat) => p.schedules[cat])) ? (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">
          No publication has a publishing schedule yet.{" "}
          {scheduleLinks ? (
            <Link href={scheduleHref(scheduleLinks, brandId)} className="font-semibold text-accent hover:underline">
              Set them in {SCHEDULES_PLACE[scheduleLinks]}
            </Link>
          ) : (
            "An admin sets them in Settings → Calendar → Publishing schedules"
          )}
          , and the open slots show here.
        </p>
      ) : null}

      {weekStarts.map((week) => {
        const weekDays = planner.days.filter((d) => d >= week && d < addDays(week, 7));
        const busy = (d: string) => rows.some((r) => visible(r.cells[d]).length > 0) || (filters.live && (planner.events[d]?.length ?? 0) > 0);
        const days = weekDays.filter((d) => {
          const wd = weekday(d);
          return (wd !== 0 && wd !== 6) || busy(d);
        });
        const weekRows = rows.filter((r) => !filters.open || days.some((d) => visible(r.cells[d]).length));
        const liveRow = filters.live && days.some((d) => planner.events[d]?.length);
        const hiddenWeekend = weekDays.length > days.length;
        return (
          <section key={week} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">Week of {fmtDay(week)}</h3>
              {hiddenWeekend ? <span className="text-xs text-muted">Weekend hidden: nothing is scheduled</span> : null}
            </div>
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full min-w-[800px] table-fixed md:min-w-[860px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line bg-canvas/60 text-left">
                    <th className="sticky left-0 z-10 w-32 bg-white px-3 py-2 font-semibold md:static md:w-48 md:bg-transparent">Publication</th>
                    {days.map((d) => (
                      <th key={d} className={`px-3 py-2 align-top font-semibold ${d === today ? "bg-accent/10 text-accent" : planner.holidays[d] ? "bg-[#fffaeb] text-[#93370d]" : ""}`}>
                        {dayLabel(d)}
                        {d === today ? <span className="block text-[11px] font-bold tracking-wide">TODAY</span> : null}
                        {planner.holidays[d] ? <span className="block text-[11px] font-normal">{planner.holidays[d]} · market closed</span> : null}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {liveRow ? (
                    <tr className="border-b border-line bg-[#f0fdf9]">
                      <th scope="row" className="sticky left-0 z-10 bg-[#f0fdf9] px-3 py-2 text-left align-top font-normal md:static">
                        <span className="font-semibold text-[#0e9384]">Live events</span>
                        <span className="block text-xs text-muted">Editorial events and paid fulfillment</span>
                      </th>
                      {days.map((d) => (
                        <td key={d} className="space-y-1 px-2 py-2 align-top">
                          {(planner.events[d] ?? []).map((e) => (
                            <Link key={e.id} href={`/editorial/events/${e.id}`} title={e.eventType ?? undefined} className="flex items-start justify-between gap-2 rounded-md border border-[#99f6e0] border-l-[3px] border-l-[#0e9384] bg-white px-2 py-1 text-[11px] leading-tight text-[#134e48] hover:bg-[#f0fdf9]">
                              <span className="min-w-0 [overflow-wrap:anywhere]">● {e.name}</span>
                              {e.startTime ? <span className="shrink-0 font-semibold">{fmtTime(e.startTime)}</span> : null}
                            </Link>
                          ))}
                        </td>
                      ))}
                    </tr>
                  ) : null}
                  {weekRows.map((row) => {
                    const p = pubById.get(row.publication.id)!;
                    return (
                      <tr key={row.publication.id} className="border-b border-line last:border-b-0">
                        <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left align-top font-normal md:static">
                          <Chip code={p.code} color={p.color} />
                          {scheduleLinks ? (
                            <Link href={scheduleHref(scheduleLinks, brandId, p.id)} title="Edit its publishing schedule" className="mt-1 block font-semibold hover:text-accent hover:underline">
                              {p.name}
                            </Link>
                          ) : (
                            <span className="mt-1 block font-semibold">{p.name}</span>
                          )}
                          {p.schedules.issue || !p.others.length ? <span className="block text-xs text-muted">{[p.summary, p.sendTime].filter(Boolean).join(" · ")}</span> : null}
                          {p.others.map((o) => (
                            <span key={o} className="block text-xs text-muted">
                              {o}
                            </span>
                          ))}
                          {row.nextDate ? <span className="block text-xs text-accent">Next: {dayLabel(row.nextDate)}</span> : null}
                        </th>
                        {days.map((d) => (
                          <td key={d} className={`group space-y-1.5 px-2 py-2 align-top ${planner.holidays[d] ? "bg-[#fffaeb]/50" : ""}`}>
                            {visible(row.cells[d]).map((entry, i) => (
                              <Entry key={i} entry={entry} writable={writable} onPlan={(extra, category) => setTarget({ publicationId: p.id, date: d, fromSlot: true, extra, category })} />
                            ))}
                            {writable && !filters.open && (row.cells[d] ?? []).some((e) => e.kind === "issue") ? (
                              <button type="button" onClick={() => setTarget({ publicationId: p.id, date: d, fromSlot: false, extra: true, category: lastCategory(row.cells[d]) })} className="w-full rounded-md px-2 py-1 text-left text-xs font-semibold text-accent hover:bg-canvas focus:opacity-100 md:opacity-0 md:group-hover:opacity-100">
                                + Another item
                              </button>
                            ) : null}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  {!weekRows.length ? (
                    <tr>
                      <td colSpan={days.length + 1} className="px-3 py-4 text-sm text-muted">
                        {filters.open ? "Nothing left to plan this week." : "No scheduled publications or issues this week."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <p className="text-xs text-muted">
        Slots come from each publication&apos;s publishing schedule ({scheduleLinks ? (
          <Link href={scheduleHref(scheduleLinks, brandId)} className="text-accent hover:underline">
            {SCHEDULES_PLACE[scheduleLinks]}
          </Link>
        ) : (
          SCHEDULES_PLACE.settings
        )}
        {scheduleLinks ? "; click a publication's name to edit it" : ""}). Each publication can have an Issue, an Update and a Livestream schedule; a slot is filled only by an item of the same type on that day. A day can hold more than one item, for example a bonus issue.
        Live events are calendar events of type Editorial event or Paid fulfillment. Market holidays follow the NYSE calendar.
      </p>

      {target ? <PlanDialog key={`${target.publicationId}-${target.date}-${target.extra}-${target.category}`} target={target} publications={publications} writers={writers} onClose={() => setTarget(null)} onSaved={() => { setTarget(null); router.refresh(); }} /> : null}
    </div>
  );
}

function Count({ n, label, dot }: { n: number; label: string; dot?: string }) {
  return (
    <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-white px-3">
      {dot ? <span className={`inline-block h-2.5 w-2.5 rounded-sm ${dot}`} aria-hidden /> : null}
      <strong>{n}</strong> {label}
    </span>
  );
}

/** The category's small label (Issue, Update, Livestream). */
/** "Update · " / "Livestream · "; nothing for an Issue, so an issue-only publication stays plain. */
function categoryPrefix(category: ItemCategory): string {
  return category === "issue" ? "" : `${ITEM_CATEGORY_LABELS[category]} · `;
}

/** "+ Another item" starts as the type of the day's last item. */
function lastCategory(entries: PlannerEntry[] | undefined): ItemCategory {
  const items = (entries ?? []).filter((e) => e.kind === "issue");
  const last = items[items.length - 1];
  return last && last.kind === "issue" ? last.issue.category : "issue";
}

function CategoryTag({ category }: { category: ItemCategory }) {
  return <span className={`rounded px-1.5 text-[10px] font-semibold ${ITEM_CATEGORY_BADGE[category]}`}>{ITEM_CATEGORY_LABELS[category]}</span>;
}

function Entry({ entry, writable, onPlan }: { entry: PlannerEntry; writable: boolean; onPlan: (extra: boolean, category: ItemCategory) => void }) {
  if (entry.kind === "issue") {
    const { issue, status } = entry;
    const style = STATUS_STYLE[status]!;
    const tbd = issue.title === TOPIC_TBD;
    return (
      <Link href={`/editorial/issues/${issue.id}`} className={`block rounded-md border border-line border-l-[3px] px-2 py-1.5 hover:shadow-sm ${style.card}`}>
        <span className="flex flex-wrap items-center gap-1">
          <span className={`rounded px-1.5 text-[10px] font-bold uppercase tracking-wide ${style.badge}`}>{status === "published" ? "✓ " : ""}{SLOT_STATUS_LABELS[status]}</span>
          {issue.category !== "issue" ? <CategoryTag category={issue.category} /> : null}
          {entry.extra ? <span className="rounded bg-[#fef0c7] px-1.5 text-[10px] font-semibold text-[#93370d]">Extra</span> : null}
        </span>
        {issue.writer && status !== "published" ? <span className="mt-0.5 block text-xs text-muted">{issue.writer}</span> : null}
        <span className={`block text-[13px] leading-snug [overflow-wrap:anywhere] ${tbd ? "italic text-muted" : status === "published" ? "" : "font-semibold"}`}>{issue.title}</span>
        {issue.subject && status !== "published" ? <span className="block truncate text-[11px] text-muted">✉ {issue.subject}</span> : null}
      </Link>
    );
  }
  if (entry.kind === "open" && entry.past) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-1 rounded-md border border-dashed border-line px-2 py-1 text-[11px] text-muted">
        <span>{entry.category === "issue" ? "Not planned" : `${ITEM_CATEGORY_LABELS[entry.category]} · not planned`}</span>
        {writable ? (
          <button type="button" onClick={() => onPlan(false, entry.category)} className="inline-flex min-h-8 items-center px-1 font-semibold text-accent hover:underline">
            + Plan
          </button>
        ) : null}
      </div>
    );
  }
  if (entry.kind === "open") {
    const faint = entry.beyondHorizon;
    return (
      <div className={`rounded-md border border-dashed px-2 py-2 text-center ${faint ? "border-line text-muted" : "border-[#98a2b3]"}`}>
        <span className="block text-[10px] font-bold uppercase tracking-wide text-muted">
          {categoryPrefix(entry.category)}{entry.beyondHorizon ? "Open later" : "Unplanned"}
        </span>
        {entry.movedFrom ? <span className="block text-[10px] text-muted">moved from {fmtDay(entry.movedFrom)} (holiday)</span> : null}
        {writable ? (
          <button type="button" onClick={() => onPlan(false, entry.category)} className="mt-0.5 inline-flex min-h-8 items-center px-2 text-sm font-semibold text-accent hover:underline">
            + Plan
          </button>
        ) : null}
      </div>
    );
  }
  if (entry.kind === "skipped") return <SkippedCell skip={entry.skip} writable={writable} />;
  return (
    <div className="rounded-md border border-[#fedf89] bg-[repeating-linear-gradient(135deg,#fffaeb_0_6px,#fef0c7_6px_12px)] px-2 py-2 text-center text-xs text-[#93370d]">
      <span className="block font-semibold">
        {categoryPrefix(entry.category)}
        {entry.movedTo ? `Holiday: moved to ${dayLabel(entry.movedTo)}` : "Skipped – holiday"}
      </span>
    </div>
  );
}

/** A skipped date: Undo brings the slot back; the reason is optional and can be added or changed on the cell. */
function SkippedCell({ skip, writable }: { skip: { id: string; category: ItemCategory; reason: string | null }; writable: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="rounded-md border border-[#fedf89] bg-[repeating-linear-gradient(135deg,#fffaeb_0_6px,#fef0c7_6px_12px)] px-2 py-2 text-center text-xs text-[#93370d]">
      <span className="block font-semibold">{skip.category === "issue" ? "Skipped" : `${ITEM_CATEGORY_LABELS[skip.category]} skipped`}</span>
      {editing && writable ? (
        <form
          action={async (formData) => {
            await skipReasonAction(formData);
            setEditing(false);
          }}
          className="mt-1 space-y-1 text-left"
        >
          <input type="hidden" name="skipId" value={skip.id} />
          <input name="reason" defaultValue={skip.reason ?? ""} maxLength={300} placeholder="Why? e.g. Team offsite" aria-label="Reason for skipping" autoFocus className="pc-control w-full text-xs" />
          <span className="flex justify-center gap-1">
            <button type="submit" className="inline-flex min-h-8 items-center px-2 font-semibold underline">
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)} className="inline-flex min-h-8 items-center px-2">
              Cancel
            </button>
          </span>
        </form>
      ) : (
        <>
          {skip.reason ? <span className="block [overflow-wrap:anywhere]">{skip.reason}</span> : null}
          {writable ? (
            <span className="flex flex-wrap justify-center">
              <form action={undoSkipAction}>
                <input type="hidden" name="skipId" value={skip.id} />
                <button type="submit" className="inline-flex min-h-8 items-center px-2 font-semibold underline">
                  Undo
                </button>
              </form>
              <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-8 items-center px-2">
                {skip.reason ? "Edit reason" : "Add reason"}
              </button>
            </span>
          ) : null}
        </>
      )}
    </div>
  );
}

const INITIAL: PlannerActionState = { ok: false };

function PlanDialog({
  target,
  publications,
  writers,
  onClose,
  onSaved,
}: {
  target: Target;
  publications: PlannerPubMeta[];
  writers: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [planState, plan, planning] = useActionState(planIssueAction, INITIAL);
  const [skipState, skip, skipping] = useActionState(skipDateAction, INITIAL);
  const [publicationId, setPublicationId] = useState(target.publicationId ?? "");
  // An open slot is filled by an item of its own category, so the type is fixed there; otherwise pick one.
  const slot = target.fromSlot && !target.extra;
  const [category, setCategory] = useState<ItemCategory>(target.category);
  const noun = ITEM_CATEGORY_NOUNS[category];
  const pub = publications.find((p) => p.id === publicationId) ?? null;
  const sendTime = pub?.sendTimes[category] ?? "";
  const usual = pub?.usualWriter ?? null;
  const writerOptions = [...(usual ? [usual] : []), ...writers.filter((w) => w !== usual)];

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useEffect(() => {
    if (planState.ok || skipState.ok) onSaved();
  }, [planState.at, skipState.at]);

  const error = planState.error ?? skipState.error;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
      className="w-[min(100vw-2rem,46rem)] rounded-2xl border border-line bg-white p-0 text-ink shadow-xl backdrop:bg-black/40"
      aria-labelledby="plan-title"
    >
      <form action={plan}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="plan-title" className="text-lg font-semibold">
              {target.extra ? `Plan another ${noun}` : `Plan this ${noun}`}
            </h2>
            <p className="text-sm text-muted">{target.fromSlot && pub ? `Open ${noun} slot from the ${pub.name} schedule` : `Adds ${noun === "livestream" ? "a" : "an"} ${noun} to the calendar`}</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-lg hover:bg-canvas" aria-label="Close">
            ×
          </button>
        </div>
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Date
            <input type="date" name="mailDate" defaultValue={target.date} required className="pc-control mt-1 w-full" />
            {sendTime ? <span className="mt-1 block text-xs font-normal text-muted">Sends at {sendTime}</span> : null}
          </label>
          <div className="text-sm font-medium">
            Publication
            {target.publicationId && pub ? (
              <div className="mt-1 flex min-h-11 items-center gap-2 rounded-md border border-line bg-canvas px-3">
                <input type="hidden" name="publicationId" value={pub.id} />
                <Chip code={pub.code} color={pub.color} />
                <span className="font-semibold">{pub.name}</span>
              </div>
            ) : (
              <select name="publicationId" value={publicationId} onChange={(e) => setPublicationId(e.target.value)} required className="pc-control mt-1 w-full">
                <option value="">Pick a publication</option>
                {publications.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            )}
          </div>
          {slot ? (
            <div className="text-sm font-medium">
              Type
              <input type="hidden" name="issueType" value={category} />
              <div className="mt-1 flex min-h-11 items-center gap-2 rounded-md border border-line bg-canvas px-3">
                <CategoryTag category={category} />
                <span className="text-xs font-normal text-muted">fills the {noun} slot</span>
              </div>
            </div>
          ) : (
            <fieldset className="text-sm">
              <legend className="font-medium">Type</legend>
              <div className="mt-1 flex flex-wrap gap-1 rounded-md border border-line p-1">
                {ITEM_CATEGORIES.map((t) => (
                  <label key={t} className="cursor-pointer">
                    <input type="radio" name="issueType" value={t} checked={t === category} onChange={() => setCategory(t)} className="peer sr-only" />
                    <span className="inline-flex min-h-9 items-center rounded px-2.5 font-medium text-muted peer-checked:bg-accent/10 peer-checked:text-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent">{ITEM_CATEGORY_LABELS[t]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-sm font-medium">
            Writer
            <select key={publicationId} name="writer" defaultValue={usual ?? ""} className="pc-control mt-1 w-full">
              <option value="">No writer yet</option>
              {writerOptions.map((w) => (
                <option key={w} value={w}>
                  {w === usual ? `${w} (usual writer)` : w}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium sm:col-span-2">
            Topic <span className="font-normal text-muted">optional, can wait</span>
            <input name="title" maxLength={200} placeholder="e.g. The earnings trade I'm watching" className="pc-control mt-1 w-full" />
          </label>
          <label className="block text-sm font-medium sm:col-span-2">
            Notes
            <textarea name="notes" rows={3} className="pc-control mt-1 w-full" />
          </label>
        </div>
        {error ? <p className="mx-5 mb-3 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#b42318]">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas/50 px-5 py-4">
          {target.fromSlot && !target.extra && pub ? (
            <button type="submit" form="planner-skip" disabled={skipping} className="inline-flex min-h-11 items-center rounded-md border border-[#fedf89] bg-[#fffaeb] px-3.5 text-sm font-semibold text-[#93370d] disabled:opacity-60">
              {skipping ? "Skipping…" : "Skip this date"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => ref.current?.close()} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
              Cancel
            </button>
            <button type="submit" disabled={planning} className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white disabled:opacity-60">
              {planning ? "Creating…" : `Create ${noun}`}
            </button>
          </div>
        </div>
      </form>
      {target.fromSlot && !target.extra && pub ? (
        <form id="planner-skip" action={skip} hidden>
          <input type="hidden" name="publicationId" value={pub.id} />
          <input type="hidden" name="mailDate" value={target.date} />
          <input type="hidden" name="category" value={category} />
        </form>
      ) : null}
      <p className="px-5 pb-4 text-xs text-muted">
        Create {noun} adds a real {noun} to the calendar, assigned to the writer.{slot ? ` Skip this date marks the ${noun} on ${fmtDayFull(target.date)} as skipped; you can add a reason or undo it in the Editorial Calendar.` : ""}
      </p>
    </dialog>
  );
}
