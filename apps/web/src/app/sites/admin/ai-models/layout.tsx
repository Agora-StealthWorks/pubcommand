import { hasFullPlatformAccess, platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { TabLink } from "@/components/tab-link";
import { Denied, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";

/** AI Models: speed, cost and failures of every AI feature, its model, and a test bench. Staff who can manage apps. */
export default async function AiModelsLayout({ children }: { children: React.ReactNode }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) return <Denied />;
  // The MCP Advisor tab is for super admins only (its page checks again).
  const tabs = [
    { href: "/ai-models", label: "Dashboard", show: true },
    { href: "/ai-models/mcp-advisor", label: "MCP Advisor", show: hasFullPlatformAccess(staff.role) },
  ].filter((tab) => tab.show);
  return (
    <div className="min-w-0">
      <PageHeader
        title="AI Models"
        description="How fast, how costly and how reliable each AI feature is, which model it uses, and a test bench to try other models on real requests."
      />
      {tabs.length > 1 ? (
        <nav className="mb-5 flex flex-wrap items-center gap-1 border-b border-line pb-2" aria-label="AI Models">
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
