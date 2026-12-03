import { agentLevelLabel, agentPlatformLabel, type AgentLevel } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { decideLevelRequest } from "@/features/agents/actions";
import { orgCanDo } from "@/features/agents/can-do";
import { toolCatalog } from "@/features/agents/catalog";
import { PLATFORM_TEAM_NAME } from "@/features/agents/display-actor";
import { LevelBadge } from "@/features/agents/level-badge";
import { agentsPage, when } from "@/features/agents/page-access";

/** AI Agents MCP → Requests (org admins with agents.manage): owners asking for a higher level for their agent. */
export default async function LevelRequestsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await agentsPage(slug);
  if (!access) notFound();
  if (!access.canManage) return <Denied title="Only admins who manage AI agents decide requests" />;
  const { ctx } = access;
  const db = tenantDb(ctx.resolved.id);
  const [pending, decided] = await Promise.all([
    db.aiAgentLevelRequest.findMany({ where: { status: "pending", agent: { scope: "organization", removedAt: null } }, include: { agent: true }, orderBy: { createdAt: "asc" } }),
    db.aiAgentLevelRequest.findMany({ where: { status: { not: "pending" }, agent: { scope: "organization" } }, include: { agent: true }, orderBy: { decidedAt: "desc" }, take: 10 }),
  ]);
  // Names of this organization's people only. A decision shows as the PubCommand team only when its
  // audit entry says it was made from the console (via: "console"); anyone else not here is a former member.
  const [members, decisions] = await Promise.all([
    db.membership.findMany({
      where: { userId: { in: [...new Set([...pending, ...decided].flatMap((row) => [row.requestedById, row.decidedById]).filter((id): id is string => Boolean(id)))] } },
      select: { userId: true, user: { select: { name: true, email: true } } },
    }),
    decided.length
      ? db.auditLog.findMany({ where: { targetType: "ai_agent_level_request", targetId: { in: decided.map((row) => row.id) }, action: { in: ["agents.level.request_approved", "agents.level.request_denied"] } }, select: { targetId: true, metadata: true } })
      : Promise.resolve([]),
  ]);
  const memberName = new Map(members.map((member) => [member.userId, member.user.name || member.user.email]));
  const fromConsole = new Set(decisions.filter((entry) => (entry.metadata as { via?: unknown } | null)?.via === "console").map((entry) => entry.targetId));
  const nameOf = { get: (id: string) => memberName.get(id) ?? "a former member" };
  const decidedBy = (request: { id: string; decidedById: string | null }) => (fromConsole.has(request.id) ? PLATFORM_TEAM_NAME : request.decidedById ? nameOf.get(request.decidedById) : null);
  const catalog = toolCatalog();
  const entitled = ctx.subject.entitledModuleIds;
  const gains = (agent: { level: string; customAccess: unknown; accessFromRole: boolean }, requested: string) => {
    const after = orgCanDo({ level: requested as AgentLevel, entitled, catalog }).can;
    if (agent.accessFromRole) return after;
    const before = new Set(orgCanDo({ level: agent.level as AgentLevel, customAccess: agent.customAccess, entitled, catalog }).can.map((line) => `${line.area}|${line.what}`));
    return after.filter((line) => !before.has(`${line.area}|${line.what}`));
  };

  return (
    <div className="min-w-0 max-w-4xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="text-sm text-muted">People ask here when their agent needs more than Org Viewer. Approving gives the agent that level at once; you can change any agent&apos;s level on its page.</p>
      {pending.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">No requests are waiting.</p>
      ) : (
        pending.map((request) => {
          const added = gains(request.agent, request.requestedLevel);
          return (
            <article key={request.id} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/agents/${request.agentId}`} className="text-base font-semibold text-accent">
                  {request.agent.name}
                </Link>
                <Badge tone="accent">{agentPlatformLabel(request.agent.platform)}</Badge>
                <LevelBadge level={request.agent.level} accessFromRole={request.agent.accessFromRole} />
                <span aria-hidden>→</span>
                <LevelBadge level={request.requestedLevel} />
              </div>
              <p className="mt-1 text-xs text-muted">
                Asked by {nameOf.get(request.requestedById)} · {when(request.createdAt)}
              </p>
              {request.note ? <p className="mt-2 text-sm">“{request.note}”</p> : null}
              {added.length ? (
                <div className="mt-2 text-sm">
                  <p className="font-semibold">It would also be able to:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {added.map((line) => (
                      <li key={`${line.area}-${line.what}`}>
                        <span className="font-semibold">{line.area}:</span> {line.what}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {(["approve", "deny"] as const).map((decision) => (
                  <form key={decision} action={decideLevelRequest}>
                    <input type="hidden" name="requestId" value={request.id} />
                    <input type="hidden" name="decision" value={decision} />
                    <Button type="submit" variant={decision === "approve" ? "primary" : "secondary"}>
                      {decision === "approve" ? `Approve ${agentLevelLabel(request.requestedLevel)}` : "Deny"}
                    </Button>
                  </form>
                ))}
                <Link href={`/agents/${request.agentId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
                  Set another level
                </Link>
              </div>
            </article>
          );
        })
      )}
      {decided.length ? (
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Recently decided</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {decided.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-semibold">{request.agent.name}</span>
                <span className="text-muted">asked for {agentLevelLabel(request.requestedLevel)}</span>
                <Badge tone={request.status === "approved" ? "ok" : "neutral"}>{request.status === "approved" ? "Approved" : "Denied"}</Badge>
                <span className="text-muted">
                  {decidedBy(request) ? `by ${decidedBy(request)} · ` : ""}
                  {when(request.decidedAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
