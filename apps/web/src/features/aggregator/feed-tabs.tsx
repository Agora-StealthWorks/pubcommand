import { TabLink } from "@/components/tab-link";

/** The feed's tab bar, drawn by its layout: TabLink highlights the open tab in the browser. */
export function FeedTabs({ feedId, canEdit }: { feedId: string; canEdit: boolean }) {
  const base = `/aggregator/${feedId}`;
  const tabs = [
    { href: base, label: "Articles" },
    { href: `${base}/charts`, label: "Charts" },
    { href: `${base}/sources`, label: "Sources & types" },
    { href: `${base}/summaries`, label: "Daily summaries" },
    { href: `${base}/runs`, label: "Runs" },
    ...(canEdit ? [{ href: `${base}/settings`, label: "Settings" }] : []),
  ];
  const group = tabs.map(({ href }) => ({ href }));
  return (
    <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-line" aria-label="Feed sections">
      {tabs.map((tab) => (
        <TabLink
          key={tab.href}
          href={tab.href}
          group={group}
          className="-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium"
          activeClassName="border-accent text-accent"
          inactiveClassName="border-transparent text-muted hover:text-ink"
        >
          {tab.label}
        </TabLink>
      ))}
    </nav>
  );
}
