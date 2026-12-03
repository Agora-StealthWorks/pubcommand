import { Denied, PageHeader } from "@/components/ui";
import { reportingAccess } from "@/features/reporting/org-access";
import { TabLink } from "@/components/tab-link";

/** Reporting (organization app): Sales (every publication) and Pub Size (Org only or All). Sources are console-only. */
export default async function OrgReportingLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  const tabs = [
    { href: "/reporting/live", label: "Joe's Live Boards" },
    { href: "/reporting", label: "Sales" },
    { href: "/reporting/mailings", label: "Mailings" },
    { href: "/reporting/pub-size", label: "Pub Size" },
  ];
  return (
    <div className="min-w-0">
      <PageHeader title="Reporting" description="Live order boards, sales and list sizes. Amounts in USD, times in Eastern." />
      <nav className="mb-5 flex flex-wrap items-center gap-1 border-b border-line pb-2" aria-label="Reporting">
        {tabs.map((tab) => (
          <TabLink
            key={tab.href}
            href={tab.href}
            group={tabs}
            className="inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium"
            activeClassName="bg-[#eef2ff] text-[#1e3a8a]"
            inactiveClassName="text-ink hover:bg-canvas"
          >
            {tab.label}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
