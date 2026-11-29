"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Portfolio Manager pages (portfolios, call archive, import, weekly report). The publication record pages use the sidebar only. */
const TABS = [
  { href: "/performance/portfolios", label: "Portfolios" },
  { href: "/performance/archive", label: "Call archive" },
  { href: "/performance/import", label: "Import" },
  { href: "/performance/reports", label: "Weekly report" },
];

const RECORD_PAGES = ["/performance/p/", "/performance/settings", "/performance/sync"];

function isRecordPage(pathname: string): boolean {
  const tail = pathname.replace(/^\/sites\/org\/[^/]+/, "");
  return tail === "/performance" || tail === "/performance/" || RECORD_PAGES.some((prefix) => tail.startsWith(prefix));
}

/** The Portfolio Manager heading and tabs; the publication record pages carry their own headings. */
export function TrackHeader({ brandName, canWrite }: { brandName: string; canWrite: boolean }) {
  const pathname = usePathname() ?? "";
  if (isRecordPage(pathname)) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Portfolio Manager</h1>
        <p className="text-sm text-muted">{brandName} · gains from real prices, never from the AI</p>
      </div>
      <TrackTabs canWrite={canWrite} />
    </div>
  );
}

export function TrackTabs({ canWrite }: { canWrite: boolean }) {
  const pathname = usePathname() ?? "";
  const tail = pathname.replace(/^\/sites\/org\/[^/]+/, "");
  if (isRecordPage(pathname)) return null;
  const tabs = canWrite ? TABS : TABS.filter((tab) => tab.href !== "/performance/import");
  return (
    <nav className="flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1" aria-label="Portfolio Manager">
      {tabs.map((tab) => {
        const active =
          tab.href === "/performance/portfolios"
            ? !["/performance/archive", "/performance/import", "/performance/reports"].some((prefix) => tail.startsWith(prefix))
            : tail.startsWith(tab.href);
        return (
          <Link key={tab.href} href={tab.href} className={`inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold ${active ? "bg-accent text-white" : "text-ink hover:bg-canvas"}`}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
