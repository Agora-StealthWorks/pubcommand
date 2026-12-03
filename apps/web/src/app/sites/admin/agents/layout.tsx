import { platformTx } from "@pubcommand/db";
import { TabLink } from "@/components/tab-link";
import { superAdminCtx } from "@/features/agents/platform-access";
import { currentRequest } from "@/lib/request";

/** Console → AI Agents MCP (super admins): Agents · Requests · Permissions · Connectors. The OAuth consent screen stands alone. */
export default async function ConsoleAgentsLayout({ children }: { children: React.ReactNode }) {
  const { pathname } = await currentRequest();
  if (pathname.startsWith("/agents/connect") && !pathname.startsWith("/agents/connectors")) return <>{children}</>;
  const ctx = await superAdminCtx();
  // The pages show their own "super admins only" message.
  if (!ctx) return <>{children}</>;
  const requests = await platformTx((tx) => tx.aiAgentLevelRequest.count({ where: { status: "pending", agent: { scope: "organization", removedAt: null } } }));
  const tabs = [
    { href: "/agents", label: "Agents" },
    { href: "/agents/requests", label: requests ? `Requests (${requests})` : "Requests" },
    { href: "/agents/permissions", label: "Permissions" },
    { href: "/agents/connectors", label: "Connectors" },
  ];
  return (
    <div className="min-w-0">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">AI Agents MCP</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Platform agents belong to a super admin and work across the platform at a platform level. Organization agents work in one organization at an org level, set by that organization&apos;s admins or here.
        </p>
      </header>
      <nav className="mb-5 flex flex-wrap items-center gap-1 border-b border-line pb-2" aria-label="AI Agents MCP">
        {tabs.map((tab) => (
          <TabLink key={tab.href} href={tab.href} group={tabs} className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium" activeClassName="bg-[#eef2ff] text-[#1e3a8a]" inactiveClassName="text-ink hover:bg-canvas">
            {tab.label}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
