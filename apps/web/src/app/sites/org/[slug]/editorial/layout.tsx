import { can } from "@pubcommand/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { getOrgContext } from "@/lib/org";
import { TabLink } from "@/components/tab-link";
import { showsTickers } from "@/features/calendar/tickers";
import { calendarBrands } from "@/features/calendar/scope";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { CUB_COLLECTOR_ENABLED } from "../../../../../../../../modules/editorial/features";

const ALL_TABS: readonly (readonly [string, string, boolean])[] = [
  ["/editorial", "List", true],
  ["/editorial/calendar", "Calendar", true],
  ["/editorial/timeline", "Timeline", true],
  ["/editorial/analytics", "Analytics", true],
  ["/editorial/whats-working", "What's Working", true],
  ["/editorial/stats", "Send stats", true],
  ["/editorial/promos", "Promo projects", true],
  ["/editorial/cub", "CUB Collector", CUB_COLLECTOR_ENABLED],
  ["/editorial/tickers", "Tickers", true],
  ["/editorial/setup", "Setup", true],
];
// Features switched off in modules/editorial/features.ts drop out of the nav.
const TABS = ALL_TABS.filter(([, , on]) => on).map(([href, label]) => [href, label] as const);
// Analytics, What's Working and Send stats read Reporting's mailing data: shown to people who can open Reporting.
const SEND_DATA_TABS = new Set(["/editorial/analytics", "/editorial/whats-working", "/editorial/stats"]);

export default async function MarketingCalendarLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!ctx.subject.entitledModuleIds.includes("editorial")) return <Denied title="Calendar is turned off" />;
  if (!can(ctx.subject, "editorial.read", ctx.scope)) return <Denied />;
  if (!ctx.brand) return <Denied title="Add a brand in Settings → Brands first" />;
  const writable = can(ctx.subject, "editorial.write", ctx.scope);
  const scope = await calendarBrands({ brand: ctx.brand, brands: ctx.brands, subject: ctx.subject });
  // Tickers is a finance-brand view.
  const brand = ctx.brand;
  const sendData = (await sendStatsAccess(slug)).ok;
  const tabs = TABS.filter(([href]) => (href !== "/editorial/tickers" || showsTickers(brand)) && (sendData || !SEND_DATA_TABS.has(href)));
  // Event and issue pages belong to the List tab.
  const group = tabs.map(([href]) => (href === "/editorial" ? { href, match: ["/editorial/events", "/editorial/issues"] } : { href }));

  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="text-sm text-muted">Events, issues and promos for {scope.all ? `every brand of ${ctx.resolved.name}` : ctx.brand.name}.</p>
        </div>
        {writable ? (
          <div className="flex gap-2">
            <Link href="/editorial/events/new" className="inline-flex min-h-11 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white">
              + Event
            </Link>
            <Link href="/editorial/issues/new" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
              + Issue
            </Link>
          </div>
        ) : null}
      </div>
      {scope.canAll ? (
        // Plain links (full page loads): the layout is not re-rendered by in-app navigation.
        <div className="mb-3 inline-flex rounded-lg border border-line bg-white p-1 text-sm" role="group" aria-label="Brands shown">
          <a href="/editorial/scope?all=0" aria-current={scope.all ? undefined : "true"} className={`inline-flex min-h-9 items-center rounded-md px-3 font-medium ${scope.all ? "text-muted hover:text-ink" : "bg-[#eef4ff] text-accent"}`}>
            {ctx.brand.name}
          </a>
          <a href="/editorial/scope?all=1" aria-current={scope.all ? "true" : undefined} className={`inline-flex min-h-9 items-center rounded-md px-3 font-medium ${scope.all ? "bg-[#eef4ff] text-accent" : "text-muted hover:text-ink"}`}>
            All brands in this organization
          </a>
        </div>
      ) : null}
      <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Calendar sections">
        {tabs.map(([href, label]) => (
          <TabLink key={href} href={href} group={group} className="inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium" activeClassName="border-accent text-accent" inactiveClassName="border-transparent text-muted hover:text-ink">
            {label}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
