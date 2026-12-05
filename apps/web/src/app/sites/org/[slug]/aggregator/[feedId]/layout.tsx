import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { runFeedNow, setFeedStatus } from "@/features/aggregator/actions";
import { aggregatorContext, canEditFeed, feedFor } from "@/features/aggregator/context";
import { FeedTabs } from "@/features/aggregator/feed-tabs";
import { ENGINE_LABEL, FREQUENCY_LABEL, hasEnded, type Engine, type Frequency } from "../../../../../../../../../modules/aggregator/feed";

export default async function FeedLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string; feedId: string }> }) {
  const { slug, feedId } = await params;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  const { feed, access } = found;
  const edit = canEditFeed(access);
  const ended = feed.status === "ENDED" || hasEnded(feed, new Date());
  return (
    <div>
      <p className="mb-2 text-sm">
        <Link href="/aggregator" className="text-accent hover:underline">
          ← All feeds
        </Link>
      </p>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="pc-break text-2xl font-semibold">{feed.name}</h1>
          <p className="pc-break mt-1 max-w-3xl text-sm text-muted">{feed.topic}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            {ended ? <Badge>Ended</Badge> : feed.status === "PAUSED" ? <Badge tone="warn">Paused</Badge> : <Badge tone="ok">Running</Badge>}
            <span>{FREQUENCY_LABEL[feed.frequency as Frequency] ?? feed.frequency}</span>
            {feed.engine !== "PUBCOMMAND" ? <span>· {ENGINE_LABEL[feed.engine as Engine] ?? feed.engine}</span> : null}
            <span>· {feed.endsAt ? `${ended ? "ended" : "until"} ${feed.endsAt.toISOString().slice(0, 10)}` : "runs until you stop it"}</span>
            {feed.lastRunAt ? <span>· last run {feed.lastRunAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span> : null}
            {feed.scanX ? <Badge>X</Badge> : null}
            {feed.visibility === "ORG" ? <Badge>Organization</Badge> : null}
            {feed.historyStatus === "QUEUED" || feed.historyStatus === "RUNNING" ? <Badge tone="accent">Looking back in time…</Badge> : null}
          </div>
        </div>
        {edit ? (
          <div className="flex flex-wrap gap-2">
            {feed.engine !== "GROKBOT" ? (
              <form action={runFeedNow}>
                <input type="hidden" name="feedId" value={feed.id} />
                <Button type="submit">Run now</Button>
              </form>
            ) : null}
            {!ended ? (
              <form action={setFeedStatus}>
                <input type="hidden" name="feedId" value={feed.id} />
                <input type="hidden" name="status" value={feed.status === "PAUSED" ? "ACTIVE" : "PAUSED"} />
                <Button type="submit" variant="secondary">
                  {feed.status === "PAUSED" ? "Resume" : "Pause"}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
      </header>
      <FeedTabs feedId={feed.id} canEdit={edit} />
      {children}
    </div>
  );
}
