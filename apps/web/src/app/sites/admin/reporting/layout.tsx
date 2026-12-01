import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

/** Reporting: Sales (Agora sales from the daily sheet) and Sources (which sheets feed it). More reports later. */
export default async function ReportingLayout({ children }: { children: React.ReactNode }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const { pathname } = await currentRequest();
  const tabs = [
    { href: "/reporting", label: "Sales", show: true, active: pathname === "/reporting" },
    { href: "/reporting/publications", label: "Publication size", show: true, active: pathname.startsWith("/reporting/publications") },
    { href: "/reporting/sources", label: "Sources", show: platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting), active: pathname.startsWith("/reporting/sources") },
  ].filter((tab) => tab.show);
  return (
    <div className="min-w-0">
      <PageHeader title="Reporting" description="Agora sales from the daily sales sheet. Amounts in USD, dates in Eastern time." />
      {tabs.length > 1 ? (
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
      ) : null}
      {children}
    </div>
  );
}
