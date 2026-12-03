import { classifyPermissions, can, effectiveAppLevel, orgAppLevelFor, parseCustomAccess, ROLE_APP_LEVEL_LABELS, roleAppLevel, isAgentLevel, type RoleAppLevel } from "@pubcommand/core";
import { loadAccessSubject, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { saveCustomAccess } from "@/features/agents/actions";
import { LevelBadge } from "@/features/agents/level-badge";
import { agentsPage } from "@/features/agents/page-access";
import { roleAccessSections } from "@/lib/role-access";

/**
 * AI Agents MCP → an agent → Access (org admins): Custom access, per app No access / View / Edit /
 * Manage, the same per-app levels as Settings → Roles & access. Saving makes the agent Custom.
 */
export default async function AgentAccessPage({ params, searchParams }: { params: Promise<{ slug: string; agentId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug, agentId } = await params;
  const query = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(agentId)) notFound();
  const access = await agentsPage(slug);
  if (!access) notFound();
  if (!access.canManage) return <Denied title="Only admins who manage AI agents can set custom access" />;
  const { ctx } = access;
  const db = tenantDb(ctx.resolved.id);
  const agent = await db.aiAgent.findFirst({ where: { id: agentId, scope: "organization", removedAt: null } });
  if (!agent) notFound();
  const membership = await db.membership.findFirst({ where: { userId: agent.userId }, include: { role: true } });
  const sections = roleAccessSections(ctx.subject.entitledModuleIds).included.filter((section) => section.levels.length > 0);
  const classified = classifyPermissions(moduleRegistry.all());

  // Where the form starts: its custom access, its role's access (agents set up before levels), or its level.
  let start: (moduleId: string) => RoleAppLevel;
  if (agent.level === "custom" && agent.accessFromRole) {
    const subject = await loadAccessSubject(ctx.resolved.id, agent.userId, moduleRegistry.permissionModules());
    const scope = { organizationId: ctx.resolved.id, brandId: membership?.brandId ?? null };
    start = (moduleId) => {
      if (!subject) return "NONE";
      const has = (permission: string) => can(subject, permission, scope);
      const level = roleAppLevel(moduleId, has, classified);
      return level === "CUSTOM" ? effectiveAppLevel(moduleId, has, classified) : level;
    };
  } else if (agent.level === "custom") {
    const apps = parseCustomAccess(agent.customAccess).apps ?? {};
    start = (moduleId) => apps[moduleId] ?? "NONE";
  } else {
    const level = isAgentLevel(agent.level) ? orgAppLevelFor(agent.level) : null;
    start = () => level ?? "NONE";
  }

  return (
    <div className="min-w-0 max-w-3xl space-y-4">
      <Link href={`/agents/${agent.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
        {agent.name}
      </Link>
      <Flash error={query.error} />
      <section className="rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">Custom access</h2>
          <span className="text-sm text-muted">now:</span>
          <LevelBadge level={agent.level} accessFromRole={agent.accessFromRole} roleName={membership?.role.name} />
        </div>
        <p className="mt-1 text-sm text-muted">
          Pick what {agent.name} may do in each app. View lets it read; Edit also lets it add and change things; Manage adds the app&apos;s admin functions, with deletes and merges only through undoable tools. It never manages AI
          agents, people, roles, domains, billing or passwords.
          {agent.accessFromRole ? " The choices below start from what its role gives it today." : ""}
        </p>
        <form action={saveCustomAccess} className="mt-3">
          <input type="hidden" name="agentId" value={agent.id} />
          <ul className="divide-y divide-line">
            {sections.map((section) => (
              <li key={section.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 items-center gap-3 font-semibold">
                  <span aria-hidden className="text-xl">
                    {section.icon}
                  </span>
                  {section.name}
                </span>
                <select name={`app:${section.id}`} aria-label={`Access to ${section.name}`} defaultValue={section.levels.includes(start(section.id)) ? start(section.id) : "NONE"} className="pc-control w-full sm:w-44">
                  {section.levels.map((level) => (
                    <option key={level} value={level}>
                      {ROLE_APP_LEVEL_LABELS[level]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <Button type="submit" className="mt-3 w-full sm:w-auto">
            Save custom access
          </Button>
        </form>
      </section>
    </div>
  );
}
