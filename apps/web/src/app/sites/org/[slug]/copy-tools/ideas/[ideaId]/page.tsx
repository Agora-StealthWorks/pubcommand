import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { newPlatform, researchFromIdea } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { brandPublications, findIdea, listIdeas } from "@/features/copy-tools/data";
import { shortDay } from "@/features/copy-tools/tabs";
import { researchContext } from "@/features/research/context";
import { memberNames } from "@/features/research/data";
import { linkableResearch, linkedResearch } from "@/features/research/links";
import { ResearchCard } from "@/features/research/research-card";
import { IDEA_STATUS_LABELS, shownStatus } from "../../../../../../../../../../modules/copy-tools/ideas";

const TONES = { new: "accent", exploring: "warn", parked: "neutral", platform: "ok" } as const;

/**
 * One Big Idea (only its owner ever opens it): the idea, its copy platform, and the research linked to it. Research
 * linked here is owner-only until the idea's copy platform is sent; then it moves to the promo project.
 */
export default async function BigIdeaPage({ params, searchParams }: { params: Promise<{ slug: string; ideaId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, ideaId } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const idea = await findIdea(viewer, ideaId);
  if (!idea) notFound();
  const [withPlatforms, publications, research] = await Promise.all([listIdeas(viewer), brandPublications(viewer), viewer.canResearch ? researchContext(slug) : null]);
  const platforms = withPlatforms.find((i) => i.id === idea.id)?.platforms ?? [];
  const sent = platforms.filter((p) => p.status === "sent");
  const shown = shownStatus(idea.status, sent.length > 0);
  const publication = publications.find((p) => p.id === idea.publicationId);
  const researchViewer = research?.ok ? research.viewer : null;
  const [items, linkable] = researchViewer ? await Promise.all([linkedResearch(researchViewer, { ideaId: idea.id }), linkableResearch(researchViewer, { ideaId: idea.id })]) : [[], []];
  const names = researchViewer ? await memberNames(viewer.organizationId, items.map((r) => r.ownerId)) : new Map<string, string>();
  for (const r of items) if (r.ownerId === viewer.userId) names.set(r.ownerId, "You");

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm">
        <Link href="/copy-tools" className="text-accent hover:underline">
          Big Ideas
        </Link>{" "}
        / <span className="text-muted">{idea.title}</span>
      </p>
      <Flash error={query.error} notice={query.notice} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              {publication ? <Badge>{publication.code ?? publication.name}</Badge> : null}
              <Badge tone={TONES[shown]}>{IDEA_STATUS_LABELS[shown]}</Badge>
              <span className="ml-auto text-muted">Added {shortDay(idea.createdAt)}</span>
            </div>
            <h2 className="pc-break text-xl font-semibold">{idea.title}</h2>
            {idea.body ? <p className="pc-break mt-2 whitespace-pre-line text-sm">{idea.body}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={`/copy-tools?edit=${idea.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                Edit idea
              </Link>
              {platforms[0] ? (
                <Link href={`/copy-tools/platforms/${(sent[0] ?? platforms[0]).id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                  {sent.length ? `Open copy platform v${sent[0]!.versionNo}` : "Continue copy platform"}
                </Link>
              ) : viewer.canWrite ? (
                <form action={newPlatform}>
                  <input type="hidden" name="ideaId" value={idea.id} />
                  <button type="submit" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                    Create copy platform
                  </button>
                </form>
              ) : null}
            </div>
            {sent.length ? <p className="mt-2 text-sm text-muted">Copy platform sent {shortDay(sent[0]!.sentAt)}: its research is on the promo project now.</p> : null}
          </section>
          {researchViewer ? (
            <ResearchCard
              items={items}
              linkable={linkable}
              target={{ ideaId: idea.id }}
              back={`/copy-tools/ideas/${idea.id}`}
              names={names}
              canCreate={viewer.canWrite && viewer.canResearchWrite}
              newIdeaAction={researchFromIdea}
            />
          ) : null}
        </div>
        <aside>
          <p className="rounded-md border border-[#c7d7fe] bg-[#eef4ff] px-3 py-2 text-sm text-[#3538cd]">🔒 Only you can see this idea, and the research linked to it until its copy platform is sent.</p>
        </aside>
      </div>
    </div>
  );
}
