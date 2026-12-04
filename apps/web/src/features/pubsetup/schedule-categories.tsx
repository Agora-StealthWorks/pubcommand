import { ITEM_CATEGORIES, ITEM_CATEGORY_LABELS, type ItemCategory } from "../../../../../modules/editorial/categories";
import { hasSlots, scheduleWords, sendTimeLabel, type PublishingSchedules } from "../../../../../modules/editorial/schedule";
import { ScheduleEditor } from "./schedule-editor";

/**
 * A publication's publishing schedules, one collapsible part per category (Issue, Update, Livestream), each with
 * the schedule editor and its own Save. The Issue part is open; Update and Livestream stay closed (one line each)
 * unless `open` names them, so a publication that only sends issues looks as before. Used by Publication Setup
 * (the record's Schedule page) and Settings → Calendar → Publishing schedules.
 */
export function ScheduleCategoryEditors({
  schedules,
  open,
  ...editor
}: {
  action: (formData: FormData) => void | Promise<void>;
  publicationId: string;
  name: string;
  schedules: PublishingSchedules;
  writerId: string | null;
  writers: readonly { id: string; name: string }[];
  legacyFrequency: string | null;
  cancelHref?: string;
  footnote?: string;
  hidden?: Record<string, string>;
  /** The part to open (after a save or an error there). The Issue part is always open. */
  open?: ItemCategory | null;
}) {
  return (
    <div className="space-y-2">
      {ITEM_CATEGORIES.map((category) => {
        const schedule = schedules[category];
        const words = hasSlots(schedule) ? [scheduleWords(schedule), sendTimeLabel(schedule)].filter(Boolean).join(" · ") : category === "issue" ? "No schedule" : "Not scheduled";
        return (
          <details key={category} id={`schedule-${category}`} open={category === "issue" || open === category} className="group scroll-mt-4 rounded-xl border border-line bg-white">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm [&::-webkit-details-marker]:hidden">
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>
                ▸
              </span>
              <span className="font-semibold">{ITEM_CATEGORY_LABELS[category]}</span>
              <span className={hasSlots(schedule) ? "text-ink" : "text-muted"}>· {words}</span>
            </summary>
            <div className="px-2 pb-2">
              <ScheduleEditor {...editor} category={category} initial={schedule} />
            </div>
          </details>
        );
      })}
    </div>
  );
}
