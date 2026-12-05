/** A small badge on items a publishing schedule put on the Calendar ("Scheduled"), or that left it. */
export function ScheduleBadge({ issue }: { issue: { fromSchedule: boolean; offSchedule: boolean } }) {
  if (issue.fromSchedule) {
    return (
      <span title="Put on the Calendar by its publishing schedule (Add to Calendar)" className="shrink-0 whitespace-nowrap rounded bg-accent/10 px-1.5 text-[10px] font-semibold text-accent">
        Scheduled
      </span>
    );
  }
  if (issue.offSchedule) {
    return (
      <span title="No longer on the schedule: kept because someone had edited it" className="shrink-0 whitespace-nowrap rounded bg-[#fef0c7] px-1.5 text-[10px] font-semibold text-[#93370d]">
        Off schedule
      </span>
    );
  }
  return null;
}
