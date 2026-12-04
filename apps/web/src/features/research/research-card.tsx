import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { canManage } from "../../../../../modules/research/access";
import { linkResearch, newResearchForProject, unlinkResearch } from "./link-actions";
import type { LinkedResearch } from "./links";

/**
 * The "Research projects" card on a Big Idea and on a promo project: the research linked to it (only what the viewer
 * may open), "+ Link" (research the viewer can link here) and "New research for this …". Unlinking keeps the research.
 * The page says once that idea research is owner-only (the Big Idea page's note), so rows carry no "Only you" badge.
 */
export function ResearchCard({
  items,
  linkable,
  target,
  back,
  names,
  canCreate,
  newIdeaAction,
}: {
  items: LinkedResearch[];
  linkable: { id: string; name: string }[];
  target: { ideaId: string } | { promoProjectId: string };
  back: string;
  names: Map<string, string>;
  canCreate: boolean;
  /** A Big Idea's "New research for this idea" (the Copy tools action). */
  newIdeaAction?: (formData: FormData) => Promise<void>;
}) {
  const onIdea = "ideaId" in target;
  const hidden = onIdea ? <input type="hidden" name="ideaId" value={target.ideaId} /> : <input type="hidden" name="promoProjectId" value={target.promoProjectId} />;
  const canLink = linkable.length > 0;
  return (
    <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Research projects</h2>
        {canLink || canCreate ? (
          // On phones the panel opens inside the card (full width, under the heading); from sm up it floats.
          <details className="open:basis-full sm:relative sm:open:basis-auto">
            <summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">+ Link</summary>
            <div className="mt-2 w-full space-y-3 rounded-lg border border-line bg-white p-3 sm:absolute sm:right-0 sm:z-10 sm:mt-1 sm:w-80 sm:shadow-lg">
              {canLink ? (
                <form action={linkResearch} className="space-y-2">
                  {hidden}
                  <input type="hidden" name="back" value={back} />
                  <label htmlFor={`link-${onIdea ? "idea" : "project"}`} className="block text-xs font-semibold text-muted">
                    Link research
                  </label>
                  <select id={`link-${onIdea ? "idea" : "project"}`} name="researchId" className="pc-control w-full" required defaultValue="">
                    <option value="" disabled>
                      Pick a research project…
                    </option>
                    {linkable.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" variant="secondary" className="w-full">
                    Link
                  </Button>
                </form>
              ) : null}
              {canCreate ? (
                onIdea ? (
                  newIdeaAction ? (
                    <form action={newIdeaAction} className={canLink ? "border-t border-line pt-3" : ""}>
                      {hidden}
                      <Button type="submit" size="sm" className="w-full">
                        New research for this idea
                      </Button>
                    </form>
                  ) : null
                ) : (
                  <form action={newResearchForProject} className={`space-y-2 ${canLink ? "border-t border-line pt-3" : ""}`}>
                    {hidden}
                    <input type="hidden" name="back" value={back} />
                    <label htmlFor="new-research-name" className="block text-xs font-semibold text-muted">
                      New research for this project
                    </label>
                    <input id="new-research-name" name="name" required maxLength={160} placeholder="What are you researching?" className="pc-control w-full text-sm" />
                    <Button type="submit" size="sm" className="w-full">
                      Create
                    </Button>
                  </form>
                )
              ) : null}
            </div>
          </details>
        ) : null}
      </div>
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 text-sm">
                🗂️{" "}
                <Link href={`/research/${r.id}`} className="pc-break font-semibold text-accent hover:underline">
                  {r.name}
                </Link>
                <span className="block text-xs text-muted">
                  {r.cards} cards · {r.sources} sources · {names.get(r.ownerId) ?? "Former member"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted">
                {r.superAdminView ? <span>Owner-only (you are viewing as super admin)</span> : r.ownerOnly ? null : <span>{onIdea ? "On the promo project" : "Shared with the team"}</span>}
                {canManage(r.access) ? (
                  <form action={unlinkResearch}>
                    <input type="hidden" name="researchId" value={r.id} />
                    <input type="hidden" name="which" value={onIdea ? "idea" : "project"} />
                    <input type="hidden" name="back" value={back} />
                    <button type="submit" className="min-h-9 px-2 text-muted hover:text-[#b42318]" aria-label={`Unlink ${r.name}`} title="Unlink (the research is kept)">
                      ✕
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {items.length ? null : (
        <p className="text-sm text-muted">
          {onIdea ? "No research linked yet." : "No research linked yet. Research linked to the Big Idea moves here when its copy platform is sent."}
        </p>
      )}
    </section>
  );
}
