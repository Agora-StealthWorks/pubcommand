import { agentLevelLabel, agentPlatformLabel } from "@pubcommand/core";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { LevelBadge } from "@/features/agents/level-badge";
import { when } from "@/features/agents/page-access";
import { superAdminCtx } from "@/features/agents/platform-access";
import { decideOrgLevelRequest } from "@/features/agents/platform-actions";

/** Console → AI Agents MCP → Requests: every organization's pending level requests. Super admins can decide them too. */
export default async function ConsoleLevelRequestsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can manage AI agents" />;
  const [pending, decided] = await platformTx((tx) =>
    Promise.all([
      tx.aiAgentLevelRequest.findMany({ where: { status: "pending", agent: { scope: "organization", removedAt: null } }, include: { agent: true }, orderBy: { createdAt: "asc" } }),
      tx.aiAgentLevelRequest.findMany({ where: { status: { not: "pending" } }, include: { agent: true }, orderBy: { decidedAt: "desc" }, take: 15 }),
    ]),
  );
  const rows = [...pending, ...decided];
  const [orgs, people] = await Promise.all([
    rawPrisma().organization.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.organizationId))] } }, select: { id: true, name: true } }),
    rawPrisma().user.findMany({ where: { id: { in: [...new Set(rows.flatMap((row) => [row.requestedById, row.decidedById]).filter((id): id is string => Boolean(id)))] } }, select: { id: true, name: true, email: true } }),
  ]);
  const orgName = new Map(orgs.map((org) => [org.id, org.name]));
  const nameOf = new Map(people.map((person) => [person.id, person.name || person.email]));

  return (
    <div className="min-w-0 max-w-4xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="text-sm text-muted">Owners ask their organization&apos;s admins for a higher level. Organization admins normally decide these; you can too. Each decision is in the platform and the organization audit logs.</p>
      {pending.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">No requests are waiting.</p>
      ) : (
        <ul className="space-y-3">
          {pending.map((request) => (
            <li key={request.id} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold">{request.agent.name}</span>
                <Badge tone="accent">{agentPlatformLabel(request.agent.platform)}</Badge>
                <Link href={`/orgs/${request.organizationId}`} className="text-sm font-semibold text-accent">
                  {orgName.get(request.organizationId) ?? "Organization"}
                </Link>
                <LevelBadge level={request.agent.level} accessFromRole={request.agent.accessFromRole} />
                <span aria-hidden>→</span>
                <LevelBadge level={request.requestedLevel} />
              </div>
              <p className="mt-1 text-xs text-muted">
                Asked by {nameOf.get(request.requestedById) ?? "its owner"} · {when(request.createdAt)}
              </p>
              {request.note ? <p className="mt-2 text-sm">“{request.note}”</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {(["approve", "deny"] as const).map((decision) => (
                  <form key={decision} action={decideOrgLevelRequest}>
                    <input type="hidden" name="organizationId" value={request.organizationId} />
                    <input type="hidden" name="requestId" value={request.id} />
                    <input type="hidden" name="decision" value={decision} />
                    <Button type="submit" variant={decision === "approve" ? "primary" : "secondary"}>
                      {decision === "approve" ? `Approve ${agentLevelLabel(request.requestedLevel)}` : "Deny"}
                    </Button>
                  </form>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {decided.length ? (
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Recently decided</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {decided.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-semibold">{request.agent.name}</span>
                <span className="text-muted">
                  {orgName.get(request.organizationId) ?? "Organization"} · asked for {agentLevelLabel(request.requestedLevel)}
                </span>
                <Badge tone={request.status === "approved" ? "ok" : "neutral"}>{request.status === "approved" ? "Approved" : "Denied"}</Badge>
                <span className="text-muted">
                  {request.decidedById ? `by ${nameOf.get(request.decidedById) ?? "someone"} · ` : ""}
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
