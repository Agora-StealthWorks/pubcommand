"use client";

import { usePathname } from "next/navigation";

/** The views that read the brand switch (calendarBrands); other Calendar tabs and item pages always show one brand. */
const SCOPED_VIEWS = new Set(["/editorial", "/editorial/calendar", "/editorial/timeline", "/editorial/promos"]);

function useScopedView(): boolean {
  return SCOPED_VIEWS.has((usePathname() ?? "").replace(/\/$/, ""));
}

/** The Calendar's subtitle: "every brand" only on the views the switch changes. */
export function CalendarSubtitle({ all, brandName, orgName }: { all: boolean; brandName: string; orgName: string }) {
  const scoped = useScopedView();
  return <p className="text-sm text-muted">Events, issues and promos for {all && scoped ? `every brand of ${orgName}` : brandName}.</p>;
}

/**
 * "<brand> / All brands in this organization", drawn by the Calendar layout. Read in the browser (layouts are
 * not re-rendered on navigation) so it shows only on the views it changes. Plain links: the switch sets a cookie
 * through /editorial/scope and comes back with a full page load.
 */
export function BrandScopeSwitch({ all, brandName }: { all: boolean; brandName: string }) {
  if (!useScopedView()) return null;
  const on = "bg-[#eef4ff] text-accent";
  const off = "text-muted hover:text-ink";
  return (
    <div className="mb-3 inline-flex max-w-full rounded-lg border border-line bg-white p-1 text-sm" role="group" aria-label="Brands shown">
      <a href="/editorial/scope?all=0" aria-current={all ? undefined : "true"} className={`inline-flex min-h-9 min-w-0 items-center truncate rounded-md px-3 font-medium ${all ? off : on}`}>
        {brandName}
      </a>
      <a href="/editorial/scope?all=1" aria-current={all ? "true" : undefined} className={`inline-flex min-h-9 shrink-0 items-center rounded-md px-3 font-medium ${all ? on : off}`}>
        All brands in this organization
      </a>
    </div>
  );
}
