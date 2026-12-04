import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { loadOptions } from "@/features/calendar/options";
import { loadPlanner } from "@/features/calendar/planner";
import { PlannerBoard } from "@/features/calendar/planner-board";
import { canCalendarSettings } from "@/features/promo-projects/settings-context";
import { addDays, isDay, todayIn } from "../../../../../../../../../modules/editorial/dates";
import { RANGE_WEEKS, weekStart } from "../../../../../../../../../modules/editorial/planner";

export default async function PlannerPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ from?: string; weeks?: string; pub?: string; open?: string; live?: string; error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const today = todayIn();
  const from = weekStart(isDay(query.from) ? query.from : today);
  const weeks = RANGE_WEEKS.find((n) => String(n) === query.weeks) ?? 2;
  const to = addDays(from, weeks * 7 - 1);
  const [{ planner, publications, writers }, options] = await Promise.all([loadPlanner(ctx.resolved.id, ctx.brand.id, { from, to, today }), loadOptions(ctx.resolved.id, ctx.brand.id)]);
  // People who can change Calendar settings get links to Settings → Calendar → Publishing schedules.
  const canEditSchedules = canCalendarSettings(ctx.subject, ctx.resolved.id);
  const pub = publications.some((p) => p.code === query.pub) ? query.pub! : "";

  return (
    <div>
      <Flash error={query.error} notice={query.notice} />
      <PlannerBoard
        planner={planner}
        publications={publications}
        writers={writers}
        issueTypes={options["issue.type"]}
        today={today}
        writable={ctx.canWrite}
        canEditSchedules={canEditSchedules}
        brandId={ctx.brand.id}
        from={from}
        to={to}
        weeks={weeks}
        filters={{ pub, open: query.open === "1", live: query.live !== "0" }}
      />
    </div>
  );
}
