import { AGENT_PLATFORMS, agentLevelLabel, agentPlatformLabel, ORG_LEVELS, PLATFORM_LEVELS } from "@pubcommand/core";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { mainBrain } from "@/features/main-brain/db";
import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { Denied, Flash } from "@/components/ui";
import { AgentKeyForm } from "@/features/agents/key-form";
import { ConnectCards } from "@/features/agents/connect-cards";
import { MCP_NAME } from "@/features/agents/mcp-brand";
import { when } from "@/features/agents/page-access";
import { superAdminCtx } from "@/features/agents/platform-access";
import { LevelBadge } from "@/features/agents/level-badge";
import { PLATFORM_EFFECT_OPTIONS, levelOptions } from "@/features/agents/levels";
import { changeOrgAgentLevel, createPlatformAgentWithKey, restoreAgentDeletedNotes, setPlatformMcpSwitch } from "@/features/agents/platform-actions";
import { SWITCHED_OFF_STATUS, readPlatformSwitch, switchedOffByName } from "@/features/agents/kill-switch";
import { KillSwitchCard } from "@/features/agents/kill-switch-card";

/** Admin console → AI Agents MCP: super admins' platform agents, and every organization's agents. */
export default async function PlatformAgentsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can manage platform AI agents" />;
  const day = new Date(Date.now() - 86_400_000);
  const [agents, calls] = await platformTx((tx) =>
    Promise.all([
      tx.aiAgent.findMany({ where: { removedAt: null }, orderBy: [{ scope: "desc" }, { createdAt: "asc" }] }),
      // Calls refused by the emergency off switch are not calls: left out of the counts (the MCP Advisor shows them).
      tx.aiAgentCall.groupBy({ by: ["agentId", "status"], where: { createdAt: { gte: day }, status: { not: SWITCHED_OFF_STATUS } }, _count: { _all: true } }),
    ]),
  );
  const [orgs, owners] = await Promise.all([
    rawPrisma().organization.findMany({ where: { id: { in: [...new Set(agents.map((agent) => agent.organizationId))] } }, select: { id: true, name: true } }),
    rawPrisma().user.findMany({ where: { id: { in: [...new Set(agents.map((agent) => agent.ownerUserId))] } }, select: { id: true, name: true, email: true } }),
  ]);
  const orgName = new Map(orgs.map((org) => [org.id, org.name]));
  const ownerName = new Map(owners.map((owner) => [owner.id, owner.name || owner.email]));
  const count = (agentId: string, errors = false) => calls.filter((row) => row.agentId === agentId && (!errors || row.status !== "ok")).reduce((sum, row) => sum + row._count._all, 0);
  const platformAgents = agents.filter((agent) => agent.scope === "platform");
  // Notes AI agents deleted in the last 30 days, each batch restorable here.
  const deletions = await rawPrisma().platformAuditLog.findMany({ where: { action: "agents.notes.deleted", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 30 });
  // A batch counts as restored once none of its notes are still deleted (restored by staff or by an agent).
  const restoredBatches = new Set<string>();
  for (const row of deletions) {
    const meta = (row.metadata ?? {}) as { kind?: string; organizationId?: string | null; noteIds?: unknown };
    const noteIds = Array.isArray(meta.noteIds) ? meta.noteIds.filter((id): id is string => typeof id === "string") : [];
    const stillDeleted =
      meta.kind === "master"
        ? await mainBrain((tx) => tx.mainBrainNote.count({ where: { id: { in: noteIds }, deletedAt: { not: null } } }))
        : meta.organizationId
          ? await tenantDb(meta.organizationId).knowledgePage.count({ where: { id: { in: noteIds }, deletedAt: { not: null } } })
          : 0;
    if (stillDeleted === 0) restoredBatches.add(row.id);
  }
  const deletionOrgIds = deletions.map((row) => (row.metadata as { organizationId?: string | null } | null)?.organizationId).filter((id): id is string => Boolean(id) && !orgName.has(id!));
  if (deletionOrgIds.length) for (const org of await rawPrisma().organization.findMany({ where: { id: { in: deletionOrgIds } }, select: { id: true, name: true } })) orgName.set(org.id, org.name);
  const orgAgents = agents.filter((agent) => agent.scope !== "platform");
  const mcpUrl = `${ctx.request.origin}/api/mcp`;
  const platformSwitch = await readPlatformSwitch();

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <KillSwitchCard
        title="Emergency off"
        offButton="Switch off the PubCommand MCP for everyone"
        explain="Stops every AI agent at once, platform agents and every organization's: every call is refused and no new connections or keys can be made. Organizations see that PubCommand switched agents off. Nothing is deleted, so switching back on restores everything with no reconnecting."
        details={platformSwitch}
        byName={await switchedOffByName(platformSwitch.byUserId)}
        action={setPlatformMcpSwitch}
        canChange
      />
      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">Platform agents</h2>
        {platformAgents.length ? (
          <TableScroll>
            <table className="mt-3 w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Platform</th>
                  <th className="py-2 pr-3">Belongs to</th>
                  <th className="py-2 pr-3">Level</th>
                  <th className="py-2 pr-3">Last active</th>
                  <th className="py-2 pr-3">Calls (24h)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {platformAgents.map((agent) => (
                  <tr key={agent.id}>
                    <td className="py-2 pr-3">
                      <Link href={`/agents/${agent.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent">
                        {agent.name}
                      </Link>
                      {agent.pausedAt ? (
                        <Badge tone="warn" className="ml-2">
                          Paused
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone="accent">{agentPlatformLabel(agent.platform)}</Badge>
                    </td>
                    <td className="py-2 pr-3">{agent.ownerUserId === ctx.userId ? "You" : ownerName.get(agent.ownerUserId)}</td>
                    <td className="py-2 pr-3">
                      <LevelBadge level={agent.level} />
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">{when(agent.lastActiveAt)}</td>
                    <td className="py-2 pr-3">{count(agent.id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="mt-2 text-sm text-muted">No platform agents yet.</p>
        )}
      </section>

      <section className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Connect a platform agent</h2>
          <Link href="/agents/connectors" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
            Connectors and directory listings
          </Link>
        </div>
        <ConnectCards mcpUrl={mcpUrl} apiKeyHref="#api-key" cursorName={`${MCP_NAME} Platform`} signIn="sign in to the console as a super admin and approve" />
      </section>

      <section id="api-key" className="min-w-0 max-w-3xl scroll-mt-4 rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">With an API key (Grok API, OpenAI API, scripts)</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Send the key as Authorization: Bearer pca_… to {mcpUrl}.</p>
        <AgentKeyForm
          action={createPlatformAgentWithKey}
          mcpUrl={mcpUrl}
          platforms={AGENT_PLATFORMS.map((platform) => ({ id: platform.id, label: platform.label }))}
          levels={levelOptions(PLATFORM_LEVELS)}
          defaultLevel="platform_viewer"
          effects={PLATFORM_EFFECT_OPTIONS}
        />
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">Notes deleted by AI agents</h2>
        <p className="mt-1 text-sm text-muted">The last 30 days. Restore brings a whole batch back.</p>
        {deletions.length ? (
          <ul className="mt-2 divide-y divide-line text-sm">
            {deletions.map((row) => {
              const meta = (row.metadata ?? {}) as { kind?: string; organizationId?: string | null; count?: number; reason?: string; agent?: string };
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-semibold">
                      {meta.count ?? 0} {meta.kind === "master" ? "Master Brain" : "Brain"} note{meta.count === 1 ? "" : "s"}
                    </span>
                    {meta.kind !== "master" && meta.organizationId ? <span className="text-muted"> · {orgName.get(meta.organizationId) ?? "organization"}</span> : null}
                    <span className="text-muted">
                      {" "}
                      · by {meta.agent ?? "an agent"} · {when(row.createdAt)}
                      {meta.reason ? ` · “${meta.reason}”` : ""}
                    </span>
                  </span>
                  {restoredBatches.has(row.id) ? (
                    <Badge tone="ok">Restored</Badge>
                  ) : (
                    <form action={restoreAgentDeletedNotes}>
                      <input type="hidden" name="auditId" value={row.id} />
                      <Button type="submit" variant="secondary" size="sm">
                        Restore
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">None.</p>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">Organization agents</h2>
        {orgAgents.length ? (
          <TableScroll>
            <table className="mt-3 w-full min-w-[880px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-3">Agent</th>
                  <th className="py-2 pr-3">Organization</th>
                  <th className="py-2 pr-3">Platform</th>
                  <th className="py-2 pr-3">Belongs to</th>
                  <th className="py-2 pr-3">Level</th>
                  <th className="py-2 pr-3">Last active</th>
                  <th className="py-2 pr-3">Calls / problems (24h)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orgAgents.map((agent) => (
                  <tr key={agent.id}>
                    <td className="py-2 pr-3 font-semibold">
                      {agent.name}
                      {agent.pausedAt ? (
                        <Badge tone="warn" className="ml-2">
                          Paused
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3">
                      <Link href={`/orgs/${agent.organizationId}`} className="font-semibold text-accent">
                        {orgName.get(agent.organizationId) ?? "—"}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone="accent">{agentPlatformLabel(agent.platform)}</Badge>
                    </td>
                    <td className="py-2 pr-3">{ownerName.get(agent.ownerUserId) ?? "—"}</td>
                    <td className="py-2 pr-3">
                      <LevelBadge level={agent.level} accessFromRole={agent.accessFromRole} />
                      <form action={changeOrgAgentLevel} className="mt-1 flex items-center gap-1">
                        <input type="hidden" name="organizationId" value={agent.organizationId} />
                        <input type="hidden" name="agentId" value={agent.id} />
                        <select name="level" aria-label={`Level for ${agent.name}`} defaultValue={agent.level === "custom" ? "" : agent.level} className="pc-control min-w-[8rem]">
                          {agent.level === "custom" ? (
                            <option value="" disabled>
                              Change to…
                            </option>
                          ) : null}
                          {ORG_LEVELS.filter((level) => level !== "custom").map((level) => (
                            <option key={level} value={level}>
                              {agentLevelLabel(level)}
                            </option>
                          ))}
                        </select>
                        <Button type="submit" variant="secondary" size="sm">
                          Set
                        </Button>
                      </form>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">{when(agent.lastActiveAt)}</td>
                    <td className="py-2 pr-3">
                      {count(agent.id)} / <span className={count(agent.id, true) ? "font-semibold text-[#b42318]" : ""}>{count(agent.id, true)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="mt-2 text-sm text-muted">No organization has an agent yet.</p>
        )}
      </section>
    </div>
  );
}
