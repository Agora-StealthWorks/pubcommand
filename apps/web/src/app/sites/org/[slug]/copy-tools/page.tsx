import { Badge, Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { createIdea, deleteIdea, newPlatform, researchFromIdea, setIdeaStatus, updateIdea } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { shortDay } from "@/features/copy-tools/tabs";
import { brandPublications, listIdeas } from "@/features/copy-tools/data";
import { IDEA_BODY_MAX, IDEA_STATUS_LABELS, IDEA_TITLE_MAX, shownStatus } from "../../../../../../../../modules/copy-tools/ideas";

const FILTERS = [
  ["all", "All"],
  ["new", "New"],
  ["exploring", "Exploring"],
  ["parked", "Parked"],
  ["platform", "Platform created"],
] as const;

const TONES = { new: "accent", exploring: "warn", parked: "neutral", platform: "ok" } as const;

export default async function BigIdeasPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string; q?: string; edit?: string; error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const [ideas, publications] = await Promise.all([listIdeas(viewer), brandPublications(viewer)]);
  const pubName = new Map(publications.map((p) => [p.id, p.code ?? p.name]));
  const rows = ideas.map((idea) => ({ ...idea, shown: shownStatus(idea.status, idea.platforms.some((p) => p.status === "sent")) }));
  const filter = FILTERS.some(([key]) => key === query.status) ? query.status! : "all";
  const q = (query.q ?? "").trim().toLowerCase().slice(0, 100);
  const visible = rows.filter((idea) => (filter === "all" || idea.shown === filter) && (!q || `${idea.title} ${idea.body}`.toLowerCase().includes(q)));
  const editing = query.edit ? rows.find((idea) => idea.id === query.edit) : undefined;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Big Ideas</h2>
          <p className="text-sm text-muted">Jot down an idea in one paragraph. When one is ready, turn it into a copy platform or a research project.</p>
        </div>
        <p className="rounded-md border border-[#c7d7fe] bg-[#eef4ff] px-3 py-2 text-sm text-[#3538cd]">🔒 Only you can see your ideas.</p>
      </div>
      <Flash error={query.error} notice={query.notice} />

      {viewer.canWrite ? (
        <form action={editing ? updateIdea : createIdea} className="mb-6 space-y-3 rounded-xl border border-line bg-white p-4">
          {editing ? <input type="hidden" name="ideaId" value={editing.id} /> : null}
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
            <div>
              <Label htmlFor="idea-title">Title</Label>
              <Input id="idea-title" name="title" required maxLength={IDEA_TITLE_MAX} defaultValue={editing?.title ?? ""} placeholder="A few words you will recognize later" />
            </div>
            <div>
              <Label htmlFor="idea-publication">Publication</Label>
              <select id="idea-publication" name="publicationId" className="pc-control w-full" defaultValue={editing?.publicationId ?? ""}>
                <option value="">Choose…</option>
                {publications.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.code ? ` (${p.code})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="idea-body">The big idea</Label>
            <Textarea id="idea-body" name="body" rows={4} maxLength={IDEA_BODY_MAX} defaultValue={editing?.body ?? ""} placeholder="In one paragraph: the hook, the promise and why now." />
            <p className="mt-1 text-xs text-muted">One paragraph is enough (up to {IDEA_BODY_MAX.toLocaleString("en-US")} characters). You can add detail in the copy platform.</p>
          </div>
          {editing ? (
            <div>
              <Label htmlFor="idea-status">Status</Label>
              <select id="idea-status" name="status" className="pc-control" defaultValue={editing.status}>
                <option value="new">New</option>
                <option value="exploring">Exploring</option>
                <option value="parked">Parked</option>
              </select>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {editing ? (
              <Link href="/copy-tools" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                Cancel
              </Link>
            ) : null}
            <Button type="submit">{editing ? "Save idea" : "Add idea"}</Button>
          </div>
        </form>
      ) : (
        <p className="mb-6 rounded-xl border border-line bg-white p-4 text-sm text-muted">You can look around, but adding ideas needs Copy tools edit access. Ask an admin.</p>
      )}

      {rows.length ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <nav className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1" aria-label="Filter ideas">
            {FILTERS.map(([key, label]) => {
              const count = key === "all" ? rows.length : rows.filter((idea) => idea.shown === key).length;
              const href = key === "all" ? "/copy-tools" : `/copy-tools?status=${key}`;
              return (
                <Link key={key} href={href} aria-current={filter === key ? "page" : undefined} className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-sm font-medium ${filter === key ? "bg-[#e0e7ff] text-[#1e3a8a]" : "text-muted hover:bg-canvas"}`}>
                  {label} {count}
                </Link>
              );
            })}
          </nav>
          <form action="/copy-tools" className="flex gap-2">
            {filter !== "all" ? <input type="hidden" name="status" value={filter} /> : null}
            <input name="q" defaultValue={query.q ?? ""} placeholder="Search your ideas" aria-label="Search your ideas" className="pc-control w-56 max-w-full text-sm" />
          </form>
        </div>
      ) : null}

      {visible.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((idea) => {
            const sent = idea.platforms.filter((p) => p.status === "sent");
            const draft = idea.platforms.find((p) => p.status === "draft");
            const first = sent[0] ?? draft;
            return (
              <li key={idea.id} className="flex flex-col rounded-xl border border-line bg-white p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  {idea.publicationId && pubName.get(idea.publicationId) ? <Badge>{pubName.get(idea.publicationId)}</Badge> : null}
                  <Badge tone={TONES[idea.shown]}>{IDEA_STATUS_LABELS[idea.shown]}</Badge>
                  <span className="ml-auto text-muted">Added {shortDay(idea.createdAt)}</span>
                </div>
                <Link href={`/copy-tools/ideas/${idea.id}`} className="pc-break font-semibold hover:text-accent hover:underline">
                  {idea.title}
                </Link>
                {idea.body ? <p className="pc-break mt-1 whitespace-pre-line text-sm text-muted">{idea.body}</p> : null}
                {sent.length ? (
                  <p className="mt-2 text-sm">
                    📄{" "}
                    <Link href={`/copy-tools/platforms/${sent[0]!.id}`} className="font-medium text-accent">
                      Copy platform v{sent[0]!.versionNo} · sent {shortDay(sent[0]!.sentAt)}
                    </Link>{" "}
                    → promo project
                  </p>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                  {viewer.canWrite ? (
                    first ? (
                      <Link href={`/copy-tools/platforms/${first.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                        {first.status === "sent" ? "Open copy platform" : "Continue copy platform"}
                      </Link>
                    ) : (
                      <form action={newPlatform}>
                        <input type="hidden" name="ideaId" value={idea.id} />
                        <Button type="submit">Create copy platform</Button>
                      </form>
                    )
                  ) : null}
                  {viewer.canWrite && viewer.canResearchWrite ? (
                    <form action={researchFromIdea}>
                      <input type="hidden" name="ideaId" value={idea.id} />
                      <Button type="submit" variant="secondary">
                        Create research project
                      </Button>
                    </form>
                  ) : null}
                  {viewer.canWrite ? (
                    <details className="relative ml-auto">
                      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-md px-3 text-sm text-muted hover:bg-canvas">More</summary>
                      <div className="absolute right-0 z-10 mt-1 w-56 space-y-2 rounded-lg border border-line bg-white p-3 shadow-lg">
                        <Link href={`/copy-tools?edit=${idea.id}`} className="block text-sm font-medium text-accent">
                          Edit idea
                        </Link>
                        {idea.shown !== "platform" ? (
                          <form action={setIdeaStatus} className="flex gap-2">
                            <input type="hidden" name="ideaId" value={idea.id} />
                            <select name="status" defaultValue={idea.status} aria-label="Status" className="pc-control min-w-0 flex-1 text-sm">
                              <option value="new">New</option>
                              <option value="exploring">Exploring</option>
                              <option value="parked">Parked</option>
                            </select>
                            <Button type="submit" size="sm" variant="secondary">
                              Set
                            </Button>
                          </form>
                        ) : null}
                        <form action={deleteIdea}>
                          <input type="hidden" name="ideaId" value={idea.id} />
                          <Button type="submit" size="sm" variant="danger" className="w-full">
                            Delete idea
                          </Button>
                        </form>
                      </div>
                    </details>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">{rows.length ? "No ideas match." : "No ideas yet. Add your first one above; nobody else will see it."}</p>
      )}
    </div>
  );
}
