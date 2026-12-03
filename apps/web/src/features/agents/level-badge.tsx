import { Badge } from "@pubcommand/ui";
import { agentLevelText } from "./levels";

const TONE: Record<string, "neutral" | "accent" | "warn" | "ok"> = {
  org_viewer: "neutral",
  platform_viewer: "neutral",
  org_editor: "accent",
  platform_editor: "accent",
  org_admin: "warn",
  platform_admin: "warn",
  custom: "neutral",
};

/** An agent's level as a badge: "Org Viewer", "Custom (kept from role Editor)"… */
export function LevelBadge({ level, accessFromRole, roleName, className }: { level: string; accessFromRole?: boolean | null; roleName?: string | null; className?: string }) {
  return (
    <Badge tone={TONE[level] ?? "neutral"} className={className}>
      {agentLevelText({ level, accessFromRole }, roleName)}
    </Badge>
  );
}
