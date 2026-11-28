"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** iSpy tabs. "My captures" is the org's own private Intel (uploads, Gmail, competitors, registry). */
const TABS: { href: string; label: string; match: (tail: string) => boolean }[] = [
  { href: "/ispy", label: "Feed", match: (t) => t === "/ispy" || t.startsWith("/ispy/mail") || t.startsWith("/ispy/copies") },
  { href: "/ispy/promos", label: "Promo Radar", match: (t) => t.startsWith("/ispy/promos") },
  { href: "/ispy/trends", label: "Trends", match: (t) => t.startsWith("/ispy/trends") },
  { href: "/ispy/publishers", label: "Publishers", match: (t) => t.startsWith("/ispy/publishers") },
  { href: "/ispy/videos", label: "Videos", match: (t) => t.startsWith("/ispy/videos") },
  {
    href: "/ispy/captures",
    label: "My captures",
    match: (t) => ["/ispy/captures", "/ispy/emails", "/ispy/radar", "/ispy/competitors", "/ispy/experts", "/ispy/lists", "/ispy/topics", "/ispy/registry", "/ispy/add", "/ispy/gmail"].some((p) => t.startsWith(p)),
  },
  { href: "/ispy/settings", label: "Settings", match: (t) => t.startsWith("/ispy/settings") },
];

/** Sub-tabs inside My captures (the old Intel). */
const CAPTURE_TABS: { href: string; label: string; also?: string[] }[] = [
  { href: "/ispy/captures", label: "Inbox", also: ["/ispy/emails"] },
  { href: "/ispy/radar", label: "Radar" },
  { href: "/ispy/competitors", label: "Publications" },
  { href: "/ispy/experts", label: "Registry", also: ["/ispy/lists", "/ispy/topics", "/ispy/registry"] },
  { href: "/ispy/add", label: "Add emails" },
  { href: "/ispy/gmail", label: "Gmail" },
];

function useTail(): string {
  const pathname = usePathname() ?? "";
  // Pages are rewritten under /sites/org/<slug>; match on the tail.
  return pathname.replace(/^\/sites\/org\/[^/]+/, "");
}

export function IntelTabs() {
  const tail = useTail();
  return (
    <nav className="flex max-w-full flex-wrap gap-1 rounded-lg border border-line bg-white p-1" aria-label="iSpy">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={`inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold ${tab.match(tail) ? "bg-accent text-white" : "text-ink hover:bg-canvas"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function CaptureTabs() {
  const tail = useTail();
  if (!TABS[5]!.match(tail)) return null;
  return (
    <nav className="mb-4 flex max-w-full flex-wrap gap-1 border-b border-line" aria-label="My captures">
      {CAPTURE_TABS.map((tab) => {
        const active = tab.href === "/ispy/captures" ? tail.startsWith("/ispy/captures") || tail.startsWith("/ispy/emails") : tail.startsWith(tab.href) || Boolean(tab.also?.some((p) => tail.startsWith(p)));
        return (
          <Link key={tab.href} href={tab.href} className={`-mb-px inline-flex min-h-10 items-center border-b-2 px-3 text-sm font-semibold ${active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
