import { Badge, Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { addArticle, deleteArticle, sendToResearch, setSourceState } from "@/features/aggregator/actions";
import { aggregatorContext, canEditFeed, feedFor } from "@/features/aggregator/context";
import { articleDetail, articlesTab, researchTargets } from "@/features/aggregator/data";
import { ReaderFocus } from "@/features/aggregator/reader-focus";
import { AutoRefresh } from "@/features/research/auto-refresh";
import { DETECTED_LABEL, type DetectedVia } from "../../../../../../../../../modules/aggregator/feed";

type Query = { type?: string; ticker?: string; q?: string; a?: string; add?: string; more?: string; error?: string; notice?: string };

export default async function FeedArticles({ params, searchParams }: { params: Promise<{ slug: string; feedId: string }>; searchParams: Promise<Query> }) {
  const { slug, feedId } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const found = await feedFor(viewer, feedId);
  if (!found) notFound();
  const { feed, access } = found;
  const edit = canEditFeed(access);
  const take = query.more ? 200 : 60;
  const [{ types, articles, total, digest, today }, open, targets] = await Promise.all([
    articlesTab(viewer, feed, { type: query.type, ticker: query.ticker, q: query.q, take }),
    query.a ? articleDetail(viewer, feed, query.a) : null,
    edit ? researchTargets(viewer) : [],
  ]);
  const base = `/aggregator/${feed.id}`;
  const link = (next: Partial<Query>) => {
    const params = new URLSearchParams();
    const merged = { type: query.type, ticker: query.ticker, q: query.q, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const text = params.toString();
    return text ? `${base}?${text}` : base;
  };
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const busy = articles.some((a) => a.status === "QUEUED");

  return (
    <div>
      <Flash error={query.error} notice={query.notice} />
      {busy ? (
        <p className="mb-3 text-xs text-muted">
          Reading new articles… <AutoRefresh everyMs={6000} />
        </p>
      ) : null}

      {digest ? (
        <section className="mb-4 rounded-xl border border-line bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{digest.day === today ? "Today's summary" : `Latest summary · ${digest.day}`}</h2>
            <Link href={`${base}/summaries`} className="text-sm text-accent hover:underline">
              All summaries →
            </Link>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm">{digest.summary}</p>
        </section>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={link({ type: undefined })} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${!query.type ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line bg-white"}`}>
          All
        </Link>
        {types
          .filter((t) => t.enabled)
          .map((t) => (
            <Link key={t.id} href={link({ type: t.id })} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${query.type === t.id ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line bg-white"}`}>
              {t.name} <span className="ml-1 text-xs text-muted">{t._count.articles}</span>
            </Link>
          ))}
        {query.ticker ? (
          <Link href={link({ ticker: undefined })} className="inline-flex min-h-9 items-center rounded-full border border-accent bg-accent/10 px-3 text-sm font-semibold text-accent">
            ${query.ticker} ✕
          </Link>
        ) : null}
        <form action={base} className="ml-auto flex gap-2">
          {query.type ? <input type="hidden" name="type" value={query.type} /> : null}
          <input name="q" defaultValue={query.q ?? ""} placeholder="Search articles" aria-label="Search articles" className="pc-control text-sm" />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      </div>
      {types.some((t) => !t.enabled) ? <p className="mb-3 text-xs text-muted">Articles in turned-off data types are hidden. Change that in Sources &amp; types.</p> : null}

      <div className={open ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : ""}>
        {/* On a phone an open article replaces the list; "Back to articles" brings it back. */}
        <section className={open ? "hidden min-w-0 lg:block" : "min-w-0"}>
          {edit ? (
            <details className="mb-3 rounded-xl border border-line bg-white p-3" open={Boolean(query.add)}>
              <summary className="cursor-pointer text-sm font-semibold">Add an article</summary>
              <form action={addArticle} className="mt-3 space-y-2">
                <input type="hidden" name="feedId" value={feed.id} />
                <div>
                  <Label htmlFor="add-url">Link</Label>
                  <Input id="add-url" name="url" type="url" placeholder="https://…" />
                </div>
                <div>
                  <Label htmlFor="add-text">Or paste the text</Label>
                  <Textarea id="add-text" name="text" rows={3} placeholder="For pages that need a login or block readers" />
                </div>
                <Button type="submit" variant="secondary">
                  Add article
                </Button>
              </form>
            </details>
          ) : null}
          {articles.length ? (
            <ul className={open ? "space-y-2" : "grid gap-3 sm:grid-cols-2"}>
              {articles.map((article) => (
                <li key={article.id} id={`card-${article.id}`} className="scroll-mt-4">
                  <Link
                    href={link({ a: article.id })}
                    scroll={false}
                    className={`block h-full rounded-xl border bg-white p-4 hover:border-accent ${open?.id === article.id ? "border-accent" : "border-line"}`}
                  >
                    {article.status === "QUEUED" ? (
                      <p className="text-sm text-muted">Reading {article.url ?? "pasted article"}…</p>
                    ) : article.status === "FAILED" ? (
                      <>
                        <p className="pc-break text-sm font-semibold">{article.title}</p>
                        <p className="mt-1 text-xs text-[#b42318]">Could not be read: {article.error ?? "unknown error"}</p>
                      </>
                    ) : (
                      <>
                        <p className="pc-break font-semibold">{article.title}</p>
                        {article.bigIdea ? <p className="pc-break mt-1 line-clamp-3 text-sm">{article.bigIdea}</p> : null}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                          <span>{article.source?.name ?? "Pasted"}</span>
                          <span>· {DETECTED_LABEL[article.detectedVia as DetectedVia] ?? article.detectedVia}</span>
                          <span>· {(article.publishedAt ?? article.createdAt).toISOString().slice(0, 10)}</span>
                          {article.assets.length ? <Badge>Chart</Badge> : null}
                          {article.tickers.slice(0, 4).map((t) => (
                            <Badge key={t} tone="accent">
                              ${t}
                            </Badge>
                          ))}
                          {open ? null : article.types.slice(0, 2).map((t) => (typeName.get(t.dataTypeId) ? <Badge key={t.dataTypeId}>{typeName.get(t.dataTypeId)}</Badge> : null))}
                        </div>
                      </>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">
              {query.type || query.ticker || query.q ? "No articles match." : feed.engine === "GROKBOT" ? "No articles yet. GrokBot adds them itself; set it up in Content Aggregator → Settings." : "No articles yet. The first run is collecting; this page updates in a few minutes."}
            </p>
          )}
          {total > articles.length ? (
            <p className="mt-3 text-sm">
              Showing {articles.length} of {total}.{" "}
              {!query.more ? (
                <Link href={link({ more: "1" })} className="font-semibold text-accent hover:underline">
                  Show more
                </Link>
              ) : (
                "Search or filter to find older ones."
              )}
            </p>
          ) : null}
        </section>

        {open ? (
          <aside className="min-w-0 scroll-mt-4">
            <ReaderFocus articleId={open.id} />
            {/* Back to the card that was opened, so a long feed keeps its place. */}
            <Link href={`${link({ a: undefined })}#card-${open.id}`} className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent lg:hidden">
              ← Back to articles
            </Link>
            <article className="rounded-xl border border-line bg-white p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
              <div className="flex items-start justify-between gap-2">
                <h2 className="pc-break text-lg font-semibold">{open.title}</h2>
                <Link href={link({ a: undefined })} scroll={false} aria-label="Close" className="hidden lg:inline-flex min-h-11 min-w-11 items-center justify-center text-muted hover:text-ink">
                  ✕
                </Link>
              </div>
              <p className="mt-1 text-xs text-muted">
                {open.source?.name ?? "Pasted"} · found by {DETECTED_LABEL[open.detectedVia as DetectedVia] ?? open.detectedVia}
                {open.author ? ` · ${open.author}` : ""}
                {open.publishedAt ? ` · ${open.publishedAt.toISOString().slice(0, 10)}` : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {open.url ? (
                  <a href={open.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white hover:opacity-90">
                    View original ↗
                  </a>
                ) : null}
                {edit && open.source ? (
                  <form action={setSourceState}>
                    <input type="hidden" name="feedId" value={feed.id} />
                    <input type="hidden" name="sourceId" value={open.source.id} />
                    <input type="hidden" name="state" value="MUTED" />
                    <input type="hidden" name="back" value={base} />
                    <Button type="submit" variant="secondary">
                      Mute {open.source.name}
                    </Button>
                  </form>
                ) : null}
              </div>
              {open.bigIdea ? (
                <p className="mt-3 rounded-md bg-canvas p-3 text-sm">
                  <span className="font-semibold">Big idea: </span>
                  {open.bigIdea}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {open.tickers.map((t) => (
                  <Link key={t} href={link({ ticker: t, a: undefined })}>
                    <Badge tone="accent">${t}</Badge>
                  </Link>
                ))}
                {open.types.map((t) => (
                  <Badge key={t.dataType.id}>{t.dataType.name}</Badge>
                ))}
              </div>
              {open.assets.length ? (
                <div className="mt-3 grid gap-3">
                  {open.assets.map((asset) => (
                    <figure key={asset.id} className="rounded-md border border-line p-2">
                      <img src={`/aggregator/asset/${asset.id}`} alt={asset.caption || asset.description.slice(0, 120)} className="w-full rounded" loading="lazy" />
                      <figcaption className="mt-1 text-xs text-muted">{asset.description || asset.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : null}
              {open.summary ? <p className="mt-3 text-sm">{open.summary}</p> : null}
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold">Full text</summary>
                <div className="pc-break mt-2 whitespace-pre-line text-sm">{open.fullText || "Not stored."}</div>
              </details>
              {edit && viewer.canResearchWrite && open.status === "READY" ? (
                <details className="mt-4 rounded-md border border-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Send to Research Extractor</summary>
                  <form action={sendToResearch} className="mt-3 space-y-2">
                    <input type="hidden" name="feedId" value={feed.id} />
                    <input type="hidden" name="articleId" value={open.id} />
                    <div>
                      <Label htmlFor="send-project">Project</Label>
                      <select id="send-project" name="projectId" className="pc-control w-full" defaultValue="">
                        <option value="">New Editorial project</option>
                        {targets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} · {t.kind === "EDITORIAL" ? "Editorial" : "Promo"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input type="hidden" name="kind" value="EDITORIAL" />
                    <input name="newName" className="pc-control w-full" placeholder={`New project name (default: ${feed.name})`} maxLength={160} aria-label="New project name" />
                    <p className="text-xs text-muted">Promo research must be linked to its promo project, so start promo research in Research Extractor and pick it here.</p>
                    <Button type="submit" variant="secondary">
                      Send
                    </Button>
                  </form>
                </details>
              ) : null}
              {edit ? (
                <form action={deleteArticle} className="mt-4">
                  <input type="hidden" name="feedId" value={feed.id} />
                  <input type="hidden" name="articleId" value={open.id} />
                  <button type="submit" className="min-h-11 text-sm text-[#b42318] hover:underline">
                    Remove from feed
                  </button>
                </form>
              ) : null}
            </article>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
