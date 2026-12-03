import type { ReactNode } from "react";
import { agentLevel, TOOL_EFFECT_LABELS } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { Badge } from "@pubcommand/ui";
import { CONSOLE_AGENTS_TABS, SubTabs } from "@/components/sub-tabs";
import { TableScroll } from "@/components/table-scroll";
import { Denied, PageHeader } from "@/components/ui";
import { BLOCKED_PAGES, PERMISSION_LEVELS, toolCatalog, type CatalogTool } from "@/features/agents/catalog";
import { superAdminCtx } from "@/features/agents/platform-access";

export const metadata = { title: "AI agent permissions" };

/**
 * Admin console → AI Agents → Permissions: what each kind of AI agent can do, tool by tool. Built
 * from the tool registry (features/agents/catalog.ts), so new tools show up here by themselves.
 */
export default async function AgentPermissionsPage() {
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can manage platform AI agents" />;
  const catalog = toolCatalog();
  const orgTools = catalog.filter((tool) => tool.organization);
  const platformTools = (level: "platform_viewer" | "platform_editor" | "platform_admin") => catalog.filter((tool) => tool.platform?.minLevel === level);

  // Organization tools grouped by the app their permission belongs to.
  const modules = moduleRegistry.permissionModules();
  const appName = (moduleId: string) => moduleRegistry.all().find((manifest) => manifest.id === moduleId)?.name ?? moduleId;
  const groups = new Map<string, CatalogTool[]>();
  for (const tool of orgTools) {
    const first = tool.organization!.permissions[0];
    const key = first ? appName(modules[first] ?? first.split(".")[0]!) : "Every organization agent";
    groups.set(key, [...(groups.get(key) ?? []), tool]);
  }
  const orgGroups = [...groups.entries()].sort(([a], [b]) => (a === "Every organization agent" ? -1 : b === "Every organization agent" ? 1 : a.localeCompare(b)));

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="AI Agents" description="What each kind of AI agent can do, tool by tool. This list is read from the tools themselves, so it is always current." />
      <SubTabs tabs={CONSOLE_AGENTS_TABS} active="permissions" />

      <section aria-labelledby="levels" className="min-w-0 rounded-xl border border-line bg-white p-4">
        <h2 id="levels" className="text-lg font-semibold">Levels</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {PERMISSION_LEVELS.levels.map((level) => (
            <li key={level.id}>
              <span className="font-semibold">{level.label}</span> <span className="text-muted">({level.audience === "platform" ? "console only" : level.audience === "org" ? "organizations" : "both"})</span>: {level.description}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-muted">No agent ever: {PERMISSION_LEVELS.never.map((item) => item.what.toLowerCase()).join("; ")}.</p>
      </section>

      <Level id="org" title={PERMISSION_LEVELS.organization.title} can={PERMISSION_LEVELS.organization.can} count={orgTools.length}>
        <p className="mt-2 text-sm text-muted">
          {PERMISSION_LEVELS.organization.cannot} {BLOCKED_PAGES.map((page) => <code key={page} className="mr-1 rounded bg-canvas px-1 font-mono text-xs">{page}</code>)}
        </p>
        {orgGroups.map(([group, tools]) => (
          <div key={group} className="mt-4">
            <h3 className="text-sm font-semibold">{group}</h3>
            <ToolTable tools={tools} showPermission />
          </div>
        ))}
      </Level>

      {(["platform_viewer", "platform_editor", "platform_admin"] as const).map((level) => (
        <Level key={level} id={level} title={level === "platform_viewer" ? agentLevel(level).label : `${agentLevel(level).label} adds`} can={agentLevel(level).description} count={platformTools(level).length}>
          {level === "platform_viewer" ? <p className="mt-2 text-sm text-muted">{PERMISSION_LEVELS.platform.can}</p> : null}
          <ToolTable tools={platformTools(level)} />
        </Level>
      ))}
    </div>
  );
}

function Level({ id, title, can, count, children }: { id: string; title: string; can: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-line bg-white p-4">
      <h2 id={id} className="text-lg font-semibold">
        {title} <span className="text-sm font-normal text-muted">· {count} tools</span>
      </h2>
      <p className="mt-1 text-sm">{can}</p>
      {children}
    </section>
  );
}

/** The first sentence of a tool's description. */
function short(description: string): string {
  const first = description.split(/(?<=[.!?])\s/)[0] ?? description;
  return first.length > 220 ? `${first.slice(0, 217)}…` : first;
}

function ToolTable({ tools, showPermission = false }: { tools: CatalogTool[]; showPermission?: boolean }) {
  return (
    <TableScroll>
      <table className="mt-2 w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-muted">
          <tr>
            <th className="py-2 pr-3">Tool</th>
            <th className="py-2 pr-3">What it does</th>
            {showPermission ? <th className="py-2 pr-3">Needs</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {tools.map((tool) => (
            <tr key={tool.name} className="align-top">
              <td className="py-2 pr-3">
                <span className="font-semibold">{tool.title}</span>
                <span className="block font-mono text-xs text-muted">{tool.name}</span>
              </td>
              <td className="py-2 pr-3">
                <Badge tone={tool.effect === "read" ? "neutral" : "warn"} className="mr-2">
                  {TOOL_EFFECT_LABELS[tool.effect]}
                </Badge>
                {short(tool.description)}
              </td>
              {showPermission ? (
                <td className="py-2 pr-3 whitespace-nowrap">
                  {tool.organization ? <span className="block text-xs font-semibold">{agentLevel(tool.organization.minLevel).label}+</span> : null}
                  {tool.organization?.permissions.length ? tool.organization.permissions.map((permission) => <code key={permission} className="mr-1 block font-mono text-xs">{permission}</code>) : <span className="text-muted">Nothing extra</span>}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
