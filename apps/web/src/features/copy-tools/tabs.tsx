import { TabLink } from "@/components/tab-link";

/** The Copy tools title, drawn by the Copy tools layout and by Research Extractor's layout so the tabs do not jump. */
export function CopyToolsHeader({ brandName }: { brandName: string }) {
  return (
    <div className="mb-4">
      <h1 className="text-2xl font-semibold tracking-tight">Copy tools</h1>
      <p className="text-sm text-muted">Big ideas, copy platforms and research for {brandName} promos.</p>
    </div>
  );
}

/** A day as "Dec 4, 2026" (UTC, like the stored dates). */
export function shortDay(date: Date | null | undefined): string {
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
}

/**
 * The Copy tools tab bar: Big Ideas, Copy platforms and Research Extractor (its own app, shown here), plus Email
 * settings for admins. Drawn by the Copy tools layout and by Research Extractor's layout.
 */
export function CopyToolsTabs({ research, settings }: { research: boolean; settings: boolean }) {
  const tabs: { href: string; label: string; match?: string[] }[] = [
    { href: "/copy-tools", label: "Big Ideas" },
    { href: "/copy-tools/platforms", label: "Copy platforms" },
    ...(research ? [{ href: "/research", label: "Research Extractor" }] : []),
    ...(settings ? [{ href: "/copy-tools/settings", label: "Email settings" }] : []),
  ];
  const group = tabs.map(({ href, match }) => ({ href, ...(match ? { match } : {}) }));
  return (
    <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Copy tools sections">
      {tabs.map((tab) => (
        <TabLink
          key={tab.href}
          href={tab.href}
          group={group}
          className="inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium"
          activeClassName="border-accent text-accent"
          inactiveClassName="border-transparent text-muted hover:text-ink"
        >
          {tab.label}
        </TabLink>
      ))}
    </nav>
  );
}
