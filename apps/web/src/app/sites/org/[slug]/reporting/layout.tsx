import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { reportingAccess } from "@/features/reporting/org-access";
import { currentRequest } from "@/lib/request";

/** Reporting (organization app): Sales and Pub Size for the organization's own publications. Sources are console-only. */
export default async function OrgReportingLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { pathname } = await currentRequest();
  const tail = pathname.replace(/^\/sites\/org\/[^/]+/, "");
  const tabs = [
    { href: "/reporting", label: "Sales", active: !tail.startsWith("/reporting/pub-size") },
    { href: "/reporting/pub-size", label: "Pub Size", active: tail.startsWith("/reporting/pub-size") },
  ];
  return (
    <div className="min-w-0">
      <PageHeader title="Reporting" description="Sales and list sizes of your organization's publications, from PubCommand's daily reports. Amounts in USD, dates in Eastern time." />
      <nav className="mb-5 flex flex-wrap items-center gap-1 border-b border-line pb-2" aria-label="Reporting">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className={`inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium ${tab.active ? "bg-[#eef2ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
