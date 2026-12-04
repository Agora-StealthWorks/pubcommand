import { notFound } from "next/navigation";
import { tenantDb } from "@pubcommand/db";
import { agentsPage } from "@/features/agents/page-access";
import { currentRequest } from "@/lib/request";
import { TabLink } from "@/components/tab-link";
import { readOrgSwitch, readPlatformSwitch, switchedOffByName } from "@/features/agents/kill-switch";
import { KillSwitchBanner, PlatformOffBanner } from "@/features/agents/kill-switch-card";

export default async function AgentsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await agentsPage(slug);
  if (!access) notFound();
  const { pathname } = await currentRequest();
  // The consent screen for connectors stands alone.
  if (pathname.startsWith("/agents/connect")) return <>{children}</>;
  const db = tenantDb(access.ctx.resolved.id);
  const pending = access.canApprove
    ? (await db.webPost.count({ where: { status: "pending", deletedAt: null, site: { brandId: { in: access.webPublishBrands } } } })) +
      (await db.textPost.count({ where: { status: "pending", deletedAt: null, site: { brandId: { in: access.textPublishBrands } } } }))
    : 0;
  const requests = access.canManage ? await db.aiAgentLevelRequest.count({ where: { status: "pending", agent: { scope: "organization", removedAt: null } } }) : 0;
  // The emergency off switch: PubCommand's (no names) wins over the organization's own. Who switched it off is
  // shown only to people who can manage agents (as on Settings).
  const [platformSwitch, orgSwitch] = await Promise.all([readPlatformSwitch(), readOrgSwitch(access.ctx.resolved.id)]);
  const banner = platformSwitch.off ? (
    <PlatformOffBanner />
  ) : orgSwitch.off ? (
    <KillSwitchBanner title={`AI agents are switched off for ${access.ctx.resolved.name}`} details={orgSwitch} byName={access.canManage ? await switchedOffByName(orgSwitch.byUserId) : null} />
  ) : null;
  const tabs = [
    { href: "/agents", label: "Agents" },
    ...(access.canManage ? [{ href: "/agents/requests", label: requests ? `Requests (${requests})` : "Requests" }] : []),
    ...(access.canApprove ? [{ href: "/agents/approvals", label: pending ? `Approvals (${pending})` : "Approvals" }] : []),
    { href: "/agents/settings", label: "Settings" },
    { href: "/agents/setup", label: "Connect" },
  ];
  return (
    <div>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">AI Agents MCP</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Claude, ChatGPT, GrokBot and other AI assistants working in {access.ctx.resolved.name}. Each belongs to a person here, uses that person&apos;s own AI account and has a level that says what it may do. Readers never see
          that a post came from one.
        </p>
      </header>
      <nav className="-mb-px mb-6 flex flex-wrap gap-1 border-b border-line" aria-label="AI Agents MCP">
        {/* An agent's own page (/agents/<id>) falls under the Agents tab: the longest matching tab wins. */}
        {tabs.map((tab) => (
          <TabLink key={tab.href} href={tab.href} group={tabs} className="inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium" activeClassName="border-accent text-accent" inactiveClassName="border-transparent text-muted hover:text-ink">
            {tab.label}
          </TabLink>
        ))}
      </nav>
      {banner}
      {children}
    </div>
  );
}
