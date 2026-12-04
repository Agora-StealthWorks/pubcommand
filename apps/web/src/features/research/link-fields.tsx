import { Label } from "@pubcommand/ui";
import type { ProjectPick } from "../promo-projects/data";

/**
 * The research form's optional "Big idea" (only the person's own ideas) and "Promo project" (projects in this brand)
 * pickers, on New project and in Sharing & settings. Either list is left out when the person cannot use it.
 */
export function LinkFields({
  ideas,
  projects,
  ideaId = null,
  promoProjectId = null,
  idPrefix,
  lockedIdea = false,
  stacked = false,
}: {
  ideas: { id: string; title: string }[];
  projects: ProjectPick[];
  ideaId?: string | null;
  promoProjectId?: string | null;
  idPrefix: string;
  /** Someone else's idea is linked: they may not see or change it. */
  lockedIdea?: boolean;
  /** One column (a narrow side panel). */
  stacked?: boolean;
}) {
  const ideaMissing = ideaId && !ideas.some((i) => i.id === ideaId);
  const projectMissing = promoProjectId && !projects.some((p) => p.id === promoProjectId);
  if (!ideas.length && !projects.length && !ideaId && !promoProjectId) return null;
  return (
    <div className={stacked ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
      {lockedIdea ? (
        <div>
          <p className="text-sm font-medium">Big idea</p>
          <p className="mt-1 text-sm text-muted">🔒 Linked to its owner&apos;s Big Idea (private to them).</p>
        </div>
      ) : ideas.length || ideaId ? (
        <div>
          <Label htmlFor={`${idPrefix}-idea`}>Big idea (optional)</Label>
          <select id={`${idPrefix}-idea`} name="ideaId" className="pc-control w-full" defaultValue={ideaId ?? ""}>
            <option value="">None</option>
            {ideaMissing ? <option value={ideaId}>A deleted idea</option> : null}
            {ideas.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">Only your own ideas. Until the idea&apos;s copy platform is sent, only you can see this research.</p>
        </div>
      ) : null}
      {projects.length || promoProjectId ? (
        <div>
          <Label htmlFor={`${idPrefix}-project`}>Promo project (optional)</Label>
          <select id={`${idPrefix}-project`} name="promoProjectId" className="pc-control w-full" defaultValue={promoProjectId ?? ""}>
            <option value="">None</option>
            {projectMissing ? <option value={promoProjectId}>A project you cannot open</option> : null}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.stage}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">Everyone who can open the project can read this research.</p>
        </div>
      ) : null}
    </div>
  );
}
