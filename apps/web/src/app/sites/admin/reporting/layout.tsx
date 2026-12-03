import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { TabLink } from "@/components/tab-link";
import { Denied, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";

/** Reporting: Sales (Agora sales from the daily sheet) and Sources (which sheets feed it). More reports later. */
export default async function ReportingLayout({ children }: { children: React.ReactNode }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const tabs = [
    { href: "/reporting/live", label: "Joe's Live Boards", show: true },
    { href: "/reporting", label: "Sales", show: true },
    { href: "/reporting/mailings", label: "Mailings", show: true },
    { href: "/reporting/publications", label: "Pub Size", show: true },
    { href: "/reporting/sources", label: "Sources", show: platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting) },
  ].filter((tab) => tab.show);
  return (
    <div className="min-w-0">
      <PageHeader title="Reporting" description="Live order boards and Agora sales. Amounts in USD, times in Eastern." />
      {tabs.length > 1 ? (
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
      ) : null}
      {children}
    </div>
  );
}
