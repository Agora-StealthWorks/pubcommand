import { agentLevel, TOOL_EFFECT_LABELS, type AgentLevel } from "@pubcommand/core";
import { Badge } from "@pubcommand/ui";
import { Denied } from "@/components/ui";
import { areaName } from "@/features/agents/can-do";
import { BLOCKED_PAGES, levelToolMatrix, PERMISSION_LEVELS, toolCatalog, type CatalogTool } from "@/features/agents/catalog";
import { superAdminCtx } from "@/features/agents/platform-access";

export const metadata = { title: "AI agent permissions" };

type FixedLevel = Exclude<AgentLevel, "custom">;
const COLUMNS: FixedLevel[] = ["org_viewer", "org_editor", "org_admin", "platform_viewer", "platform_editor", "platform_admin"];
const SHORT: Record<FixedLevel, string> = {
  org_viewer: "Org Viewer",
  org_editor: "Org Editor",
  org_admin: "Org Admin",
  platform_viewer: "Platform Viewer",
  platform_editor: "Platform Editor",
  platform_admin: "Platform Admin",
};

/**
 * Console → AI Agents MCP → Permissions: one table, levels across the top and every tool down the
 * side (grouped by app or area), ✓ where the level gets it. Built from the tool registry
 * (features/agents/catalog.ts: toolCatalog, levelToolMatrix), so new tools show up by themselves.
 */
export default async function AgentPermissionsPage() {
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can manage AI agents" />;
  const catalog = toolCatalog();
  const matrix = levelToolMatrix(catalog);
  const gets = Object.fromEntries(COLUMNS.map((level) => [level, new Set(matrix[level])])) as Record<FixedLevel, Set<string>>;
  const groups = new Map<string, CatalogTool[]>();
  for (const tool of catalog) {
    const name = areaName(tool.area);
    groups.set(name, [...(groups.get(name) ?? []), tool]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === "Everywhere" ? -1 : b === "Everywhere" ? 1 : a === "Platform" ? 1 : b === "Platform" ? -1 : a.localeCompare(b)));

  return (
    <div className="min-w-0 space-y-4">
      <section aria-labelledby="levels" className="min-w-0 rounded-xl border border-line bg-white p-4">
        <h2 id="levels" className="text-lg font-semibold">The levels</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PERMISSION_LEVELS.levels.map((level) => (
            <div key={level.id} className="rounded-lg border border-line p-3">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {level.label}
                <Badge>{level.audience === "platform" ? "console only" : level.audience === "org" ? "organizations" : "both"}</Badge>
                {level.id !== "custom" ? <span className="text-xs font-normal text-muted">{matrix[level.id as FixedLevel].length} tools</span> : null}
              </p>
              <p className="mt-1 text-sm text-muted">{level.description}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold">No agent ever, at any level</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {PERMISSION_LEVELS.never.map((item) => (
                <li key={item.key}>{item.what}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Pages agents cannot open</h3>
            <p className="mt-1 text-sm text-muted">{PERMISSION_LEVELS.organization.cannot} Below Admin, page buttons that delete, remove, discard, archive, merge, purge, clear, reset, unlink, retire or revoke are refused.</p>
            <p className="mt-2 flex flex-wrap gap-1">
              {BLOCKED_PAGES.map((page) => (
                <code key={page} className="rounded bg-canvas px-1 font-mono text-xs">
                  {page}
                </code>
              ))}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="matrix" className="min-w-0 rounded-xl border border-line bg-white p-4">
        <h2 id="matrix" className="text-lg font-semibold">
          Tools by level <span className="text-sm font-normal text-muted">· {catalog.length} tools</span>
        </h2>
        <p className="mt-1 text-sm text-muted">✓ means the level gets the tool (organization agents also need the app to be on). Custom agents get what their per-app access or platform switches reach. Open a group to see its tools.</p>
        <div className="mt-3 space-y-2">
          {ordered.map(([group, tools], index) => (
            <details key={group} open={index === 0} className="rounded-lg border border-line">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-semibold">
                {group} <span className="font-normal text-muted">· {tools.length}</span>
              </summary>
              <div className="pc-scroll border-t border-line">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-canvas text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        Tool
                      </th>
                      {COLUMNS.map((level) => (
                        <th key={level} scope="col" className="px-2 py-2 text-center font-semibold">
                          {SHORT[level]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {tools.map((tool) => (
                      <tr key={tool.name} className="align-top">
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          <span className="font-semibold">{tool.title}</span>{" "}
                          <Badge tone={tool.effect === "read" ? "neutral" : tool.effect === "write" ? "accent" : "warn"} className="ml-1">
                            {TOOL_EFFECT_LABELS[tool.effect]}
                          </Badge>
                          <span className="block font-mono text-xs text-muted">{tool.name}</span>
                          <span className="block text-xs text-muted">{short(tool.description)}</span>
                          {tool.organization?.permissions.length ? <span className="block text-[11px] text-muted">Needs {tool.organization.permissions.join(", ")}</span> : null}
                          {tool.undo ? <span className="block text-[11px] text-muted">Undo: {tool.undo}</span> : null}
                        </th>
                        {COLUMNS.map((level) => (
                          <td key={level} className="px-2 py-2 text-center" aria-label={`${agentLevel(level).label}: ${gets[level].has(tool.name) ? "yes" : "no"}`}>
                            {gets[level].has(tool.name) ? <span className="font-semibold text-[#067647]">✓</span> : <span className="text-line">·</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

/** The first sentence of a tool's description. */
function short(description: string): string {
  const first = description.split(/(?<=[.!?])\s/)[0] ?? description;
  return first.length > 160 ? `${first.slice(0, 157)}…` : first;
}
