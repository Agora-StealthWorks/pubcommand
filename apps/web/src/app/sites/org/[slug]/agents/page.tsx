import { AGENT_PLATFORMS, agentPlatformLabel, buildSiteUrl, isAgentEmail } from "@pubcommand/core";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TableScroll } from "@/components/table-scroll";
import { Flash } from "@/components/ui";
import { createAgentWithKey } from "@/features/agents/actions";
import { SWITCHED_OFF_STATUS } from "@/features/agents/kill-switch";
import { AgentKeyForm } from "@/features/agents/key-form";
import { MCP_NAME } from "@/features/agents/mcp-brand";
import { rootDomain } from "@/lib/auth";
import { LevelBadge } from "@/features/agents/level-badge";
import { STARTING_ORG_LEVELS, levelOptions } from "@/features/agents/levels";
import { agentsPage, when } from "@/features/agents/page-access";

export default async function AgentsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await agentsPage(slug);
  if (!access) notFound();
  const { ctx, canManage, me } = access;
  const db = tenantDb(ctx.resolved.id);
  const agents = await db.aiAgent.findMany({ where: { scope: "organization", removedAt: null, ...(canManage ? {} : { ownerUserId: me }) }, orderBy: [{ createdAt: "asc" }] });
  const memberships = await db.membership.findMany({ where: { userId: { in: agents.map((agent) => agent.userId) } }, include: { role: true } });
  const roleOf = new Map(memberships.map((membership) => [membership.userId, membership.role.name]));
  const owners = await rawPrisma().user.findMany({ where: { id: { in: [...new Set(agents.map((agent) => agent.ownerUserId))] } }, select: { id: true, name: true, email: true } });
  const ownerName = new Map(owners.map((owner) => [owner.id, owner.name || owner.email]));
  const day = new Date(Date.now() - 86_400_000);
  const counts = await Promise.all(agents.map((agent) => db.aiAgentCall.count({ where: { agentId: agent.id, createdAt: { gte: day }, status: { not: SWITCHED_OFF_STATUS } } })));
  // One address for every organization: a key or a login says which organization (used by GrokBot).
  const appMcpUrl = buildSiteUrl({ rootDomain: rootDomain(), requestHost: ctx.request.host, site: { kind: "app" }, pathname: "/api/mcp" });

  // Admins choose the owner and the starting level; everyone else adds Org Viewers for themselves.
  const people = canManage
    ? (await db.membership.findMany({ where: { status: "ACTIVE" }, include: { user: true }, orderBy: { createdAt: "asc" } }))
        .filter((membership) => !isAgentEmail(membership.user.email))
        .map((membership) => ({ id: membership.userId, label: membership.user.name ? `${membership.user.name} (${membership.user.email})` : membership.user.email }))
    : [];
  const pendingFor = new Set((await db.aiAgentLevelRequest.findMany({ where: { status: "pending", agentId: { in: agents.map((agent) => agent.id) } }, select: { agentId: true } })).map((row) => row.agentId));

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4">
        <div className="min-w-0 max-w-3xl">
          <h2 className="text-base font-semibold">Connect an assistant</h2>
          <p className="mt-1 text-sm text-muted">
            Add the {MCP_NAME} to Claude, ChatGPT or GrokBot, then sign in with your PubCommand account and pick this organization. Your agent is created for you as an Org Viewer (it reads, it changes nothing).
          </p>
        </div>
        <Link href="/agents/setup" className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white">
          Connect an assistant
        </Link>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">{canManage ? "All agents" : "Your agents"}</h2>
        {agents.length ? (
          <TableScroll>
            <table className="mt-3 w-full min-w-[760px] text-left text-sm">
              <thead className="whitespace-nowrap text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Platform</th>
                  <th className="py-2 pr-3">Belongs to</th>
                  <th className="py-2 pr-3">Level</th>
                  <th className="py-2 pr-3">Connects with</th>
                  <th className="py-2 pr-3">Last active</th>
                  <th className="py-2 pr-3">Calls (24h)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {agents.map((agent, index) => (
                  <tr key={agent.id}>
                    <td className="py-2 pr-3">
                      <Link href={`/agents/${agent.id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-accent">
                        {agent.name}
                      </Link>
                      {agent.pausedAt ? (
                        <Badge tone="warn" className="ml-2">
                          Paused
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <Badge tone="accent">{agentPlatformLabel(agent.platform)}</Badge>
                    </td>
                    <td className="py-2 pr-3">{agent.ownerUserId === me ? "You" : ownerName.get(agent.ownerUserId) ?? "Unknown"}</td>
                    <td className="py-2 pr-3">
                      <LevelBadge level={agent.level} accessFromRole={agent.accessFromRole} roleName={roleOf.get(agent.userId)} />
                      {pendingFor.has(agent.id) ? (
                        <Badge tone="warn" className="ml-2">
                          Request waiting
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3">{agent.connection === "oauth" ? "Sign-in (connector)" : "API key"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{when(agent.lastActiveAt)}</td>
                    <td className="py-2 pr-3">{counts[index] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="mt-2 text-sm text-muted">No agents yet. Use Connect an assistant above.</p>
        )}
      </section>

      <section id="api-key" className="min-w-0 scroll-mt-4">
        <div className="min-w-0 max-w-3xl rounded-xl border border-line bg-white p-4">
          <h2 className="text-base font-semibold">Advanced: with an API key (Grok API, OpenAI API, scripts)</h2>
          <p className="mb-3 mt-1 text-sm text-muted">For agents you run through an API, where you paste the MCP address and a key. The AI usage stays on that AI account.</p>
          <AgentKeyForm
            action={createAgentWithKey}
            mcpUrl={appMcpUrl}
            platforms={AGENT_PLATFORMS.map((platform) => ({ id: platform.id, label: platform.label }))}
            owners={canManage ? people : undefined}
            levels={canManage ? levelOptions(STARTING_ORG_LEVELS) : undefined}
            defaultLevel="org_viewer"
            me={me}
          />
        </div>
      </section>
    </div>
  );
}
