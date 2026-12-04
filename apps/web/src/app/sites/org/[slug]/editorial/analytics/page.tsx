import { notFound } from "next/navigation";
import { AnalyticsView } from "@/features/calendar/analytics-view";
import { calendarPage } from "@/features/calendar/context";
import { listPublications } from "@/features/calendar/data";
import { loadBrandSends } from "@/features/calendar/send-stats";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { NoSendData } from "@/features/calendar/ui";
import { toSendRow } from "../../../../../../../../../modules/editorial/analytics";
import { addDays, todayIn } from "../../../../../../../../../modules/editorial/dates";

/** Two years of sends is enough for every grain the page offers (24 months, 8 quarters). */
const HISTORY_DAYS = 731;

export default async function AnalyticsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const access = await sendStatsAccess(slug);
  if (!access.ok) return <NoSendData reason={access.reason} />;
  const today = todayIn();
  const [sends, publications] = await Promise.all([
    loadBrandSends({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, market: access.market, from: addDays(today, -HISTORY_DAYS), to: today }),
    listPublications(ctx.resolved.id, ctx.brand.id, true),
  ]);
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold">Editorial analytics</h2>
        <p className="text-sm text-muted">Every send of {ctx.brand.name}&apos;s publications, from Reporting → Mailings. Rates are worked out from the totals.</p>
      </div>
      <AnalyticsView rows={sends.map(toSendRow)} publications={publications.map((p) => ({ code: p.code.toUpperCase(), name: p.name, color: p.color }))} />
    </div>
  );
}
