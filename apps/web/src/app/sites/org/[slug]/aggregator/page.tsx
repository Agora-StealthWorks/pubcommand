import { aiConfigured } from "@pubcommand/ai";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, PageHeader } from "@/components/ui";
import { aggregatorContext, visibleFeeds } from "@/features/aggregator/context";
import { memberNames, newTodayCounts } from "@/features/aggregator/data";
import { FREQUENCY_LABEL, hasEnded, type Frequency } from "../../../../../../../../modules/aggregator/feed";

export default async function AggregatorHome({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const feeds = await visibleFeeds(viewer);
  const [counts, names] = await Promise.all([newTodayCounts(viewer.organizationId, feeds.map((f) => f.feed.id)), memberNames(viewer.organizationId, feeds.map((f) => f.feed.ownerId))]);
  const mine = feeds.filter((f) => f.feed.ownerId === viewer.userId);
  const shared = feeds.filter((f) => f.feed.ownerId !== viewer.userId);

  const list = (rows: typeof feeds, empty: string) =>
    rows.length ? (
      <ul className="grid gap-3 sm:grid-cols-2">
        {rows.map(({ feed }) => {
          const ended = feed.status === "ENDED" || hasEnded(feed, new Date());
          const fresh = counts.get(feed.id) ?? 0;
          return (
            <li key={feed.id}>
              <Link href={`/aggregator/${feed.id}`} className="block h-full rounded-xl border border-line bg-white p-4 hover:border-accent">
                <div className="flex items-start justify-between gap-2">
                  <p className="pc-break font-semibold">{feed.name}</p>
                  {fresh ? <Badge tone="accent">{fresh} new</Badge> : null}
                </div>
                <p className="pc-break mt-1 line-clamp-2 text-sm text-muted">{feed.topic}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{feed._count.articles} articles</span>
                  <span>· {FREQUENCY_LABEL[feed.frequency as Frequency] ?? feed.frequency}</span>
                  {feed.ownerId !== viewer.userId ? <span>· {names.get(feed.ownerId) ?? "Former member"}</span> : null}
                  {ended ? <Badge>Ended</Badge> : feed.status === "PAUSED" ? <Badge tone="warn">Paused</Badge> : <Badge tone="ok">Running</Badge>}
                  {feed.visibility === "ORG" ? <Badge>Organization</Badge> : feed.shares.length ? <Badge>Shared</Badge> : null}
                  {feed.engine !== "PUBCOMMAND" ? <Badge tone="accent">GrokBot</Badge> : null}
                </div>
                <p className="mt-2 text-xs text-muted">{feed.endsAt ? `${ended ? "Ended" : "Runs until"} ${feed.endsAt.toISOString().slice(0, 10)}` : "Runs until you stop it"}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    ) : (
      <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">{empty}</p>
    );

  return (
    <div>
      <PageHeader
        title="Content Aggregator"
        description="Feeds that collect articles on any topic for you: the agents search the web (and X if you want), remember good sources, pull out tickers and charts, sort articles into types and write a daily summary."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/aggregator/settings" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
              Settings
            </Link>
            {viewer.canWrite ? (
              <Link href="/aggregator/new" className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">
                New feed
              </Link>
            ) : null}
          </div>
        }
      />
      <Flash error={query.error} notice={query.notice} />
      {!aiConfigured() ? (
        <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          The AI key is not set, so feeds cannot collect. Add <code>OPENROUTER_API_KEY</code>. You can still add articles by hand.
        </p>
      ) : null}
      <h2 className="mb-2 text-sm font-semibold">My feeds</h2>
      {list(mine, viewer.canWrite ? "No feeds yet. Press New feed and say what you are looking for." : "You can open feeds shared with you. Ask an admin for aggregator.write to make your own.")}
      {shared.length ? (
        <>
          <h2 className="mb-2 mt-6 text-sm font-semibold">Shared with me</h2>
          {list(shared, "")}
        </>
      ) : null}
    </div>
  );
}
