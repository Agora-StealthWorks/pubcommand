import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@pubcommand/ui";
import { calendarPage } from "@/features/calendar/context";
import { listPublications, loadUpcomingIssues } from "@/features/calendar/data";
import { ScheduleBadge } from "@/features/calendar/schedule-badge";
import { BrandScopeSwitch } from "@/features/calendar/scope-switch";
import { calendarBrands, itemHref } from "@/features/calendar/scope";
import { PubChip } from "@/features/calendar/ui";
import { upcomingEditorial } from "../../../../../../../../../modules/editorial/upcoming";
import { ITEM_CATEGORIES, ITEM_CATEGORY_PLURALS, ITEM_TYPE_BADGE, ITEM_TYPE_LABELS, isItemCategory, itemTypeOf } from "../../../../../../../../../modules/editorial/categories";
import { addDays, addMonths, fmtDayFull, todayIn } from "../../../../../../../../../modules/editorial/dates";
import { STAGE_COLORS } from "../../../../../../../../../modules/editorial/stages";

export const metadata = { title: "Upcoming editorial" };

type Query = { itype?: string; brand?: string };

/**
 * Calendar → Upcoming editorial: a plain list of the editorial items (issues, updates and livestreams, scheduled or
 * not) for the next 6 months, grouped by day. Events and promo launches are on the List; slots still to plan are in the
 * Editorial Calendar.
 */
export default async function UpcomingEditorialPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const today = todayIn();
  const scope = await calendarBrands(ctx);
  const brandFilter = scope.all && scope.brandIds.includes(query.brand ?? "") ? query.brand! : null;
  const brandIds = brandFilter ? [brandFilter] : scope.brandIds;
  // The next 6 months: issues, updates and livestreams only.
  const until = addDays(addMonths(today, 6), -1);
  const [issues, publications] = await Promise.all([loadUpcomingIssues(ctx.resolved.id, brandIds, today, until), listPublications(ctx.resolved.id, brandIds, true)]);
  const category = isItemCategory(query.itype) ? query.itype : null;
  const days = upcomingEditorial(issues, { today, category });
  const color = new Map(publications.map((p) => [p.code, p.color]));
  const count = days.reduce((n, d) => n + d.items.length, 0);

  return (
    <div className="min-w-0 max-w-4xl space-y-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Upcoming editorial</h2>
        <p className="mt-1 text-sm text-muted">
          Every issue, update and livestream for the next 6 months, by day. Plan the ones still to write in the{" "}
          <Link href="/editorial/planner" className="font-semibold text-accent hover:underline">
            Editorial Calendar
          </Link>
          .
        </p>
      </div>
      <form action="/editorial/upcoming" className="flex flex-wrap items-center gap-2">
        {scope.canAll ? <BrandScopeSwitch all={scope.all} brandName={ctx.brand.name} /> : null}
        {scope.all ? (
          <select name="brand" defaultValue={brandFilter ?? ""} aria-label="Brand" className="pc-control">
            <option value="">Every brand</option>
            {scope.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : null}
        <select name="itype" defaultValue={category ?? ""} aria-label="Type" className="pc-control">
          <option value="">Issues, updates and livestreams</option>
          {ITEM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {ITEM_CATEGORY_PLURALS[c]} only
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        <span className="text-sm text-muted">
          {count} item{count === 1 ? "" : "s"}
        </span>
      </form>

      {days.map((day) => (
        <section key={day.date} aria-label={fmtDayFull(day.date)}>
          <h3 className={`mb-2 text-sm font-semibold ${day.date === today ? "text-accent" : ""}`}>
            {fmtDayFull(day.date)}
            {day.date === today ? " · Today" : ""}
          </h3>
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {day.items.map((i) => {
              const c = color.get(i.publicationCode) ?? STAGE_COLORS.issue;
              const type = itemTypeOf(i.issueType);
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5" style={{ borderLeft: `5px solid ${c}` }}>
                  <PubChip code={i.publicationCode} color={c} />
                  {type !== "issue" ? <span className={`shrink-0 rounded px-1.5 text-[11px] font-semibold ${ITEM_TYPE_BADGE[type]}`}>{ITEM_TYPE_LABELS[type]}</span> : null}
                  <Link prefetch={false} href={itemHref("issue", i.id, i.brandId, ctx.brand.id)} className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-medium hover:underline">
                    {i.title}
                  </Link>
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[#eef4ff] px-2.5 py-0.5 text-xs font-semibold text-[#1e3a8a]">{i.status}</span>
                  <ScheduleBadge issue={i} />
                  {scope.all ? <span className="text-xs text-muted">{scope.nameOf(i.brandId)}</span> : null}
                  <span className="w-full pl-0.5 text-xs text-muted sm:w-auto">{i.writer || "No writer yet"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {days.length === 0 ? <p className="rounded-xl border border-line bg-white px-4 py-8 text-center text-sm text-muted">Nothing coming up yet. Plan items in the Editorial Calendar.</p> : null}
    </div>
  );
}
