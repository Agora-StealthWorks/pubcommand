import { notFound } from "next/navigation";
import { AnalyticsView } from "@/features/calendar/analytics-view";
import { calendarPage } from "@/features/calendar/context";
import { listPublications } from "@/features/calendar/data";
import { PeriodSelect } from "@/features/calendar/period-select";
import { SendsTable } from "@/features/calendar/sends-table";
import { brandDailyTotals, brandRegistryPublications, matchedRange } from "@/features/calendar/send-stats";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { NoSendData } from "@/features/calendar/ui";
import { analyticsPeriod, ANALYTICS_PERIODS, analyticsHref, chartDataFrom } from "../../../../../../../../../modules/editorial/analytics";
import { fmtDayFull, todayIn } from "../../../../../../../../../modules/editorial/dates";

type Query = { days?: string; from?: string; to?: string; page?: string };

/**
 * Analytics: the brand's publications' email sends from Reporting → Mailings (the only source of editorial stats).
 * One period control for the whole page: the charts and totals, then the Sends table (each send with its issue).
 */
export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const access = await sendStatsAccess(slug);
  if (!access.ok) return <NoSendData reason={access.reason} fix={access.fix} />;
  const period = analyticsPeriod(query, todayIn());
  const page = Number.parseInt(query.page ?? "", 10) || 1;
  // The brand's registry publications once per request, for both reads.
  const registry = await brandRegistryPublications(ctx.resolved.id, ctx.brand.id);
  const scope = { organizationId: ctx.resolved.id, brandId: ctx.brand.id, market: access.market, registry, from: period.from, to: period.to };
  const [daily, range, publications] = await Promise.all([
    // Charts start at the first whole week, month or quarter holding `from`; totals keep the exact period.
    brandDailyTotals({ ...scope, from: chartDataFrom(period.from) }),
    matchedRange({ ...scope, page }),
    listPublications(ctx.resolved.id, ctx.brand.id, true),
  ]);
  const options = [
    ...ANALYTICS_PERIODS.map((p) => ({ value: String(p.days), label: p.label })),
    ...(period.days == null ? [{ value: "custom", label: `${fmtDayFull(period.from)} to ${fmtDayFull(period.to)}` }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">Editorial analytics</h2>
          <p className="text-sm text-muted">
            Every email send of {ctx.brand.name}&apos;s publications, from Reporting → Mailings · {fmtDayFull(period.from)} to {fmtDayFull(period.to)}
          </p>
        </div>
        <PeriodSelect
          name="days"
          value={period.days == null ? "custom" : String(period.days)}
          options={options}
          keep={{ from: period.days == null ? period.from : undefined, to: query.to && period.to === query.to ? period.to : undefined }}
        />
      </div>
      <AnalyticsView rows={daily} from={period.from} publications={publications.map((p) => ({ code: p.code.toUpperCase(), name: p.name, color: p.color }))} />
      <SendsTable
        range={range}
        pageHref={(n) => analyticsHref(period, query.to, n)}
        canWrite={ctx.canWrite}
        brandName={ctx.brand.name}
        publications={publications.map((p) => ({ code: p.code, color: p.color }))}
      />
    </div>
  );
}
