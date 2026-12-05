import { Button, Input, Label } from "@pubcommand/ui";
import { notFound, redirect } from "next/navigation";
import { Flash } from "@/components/ui";
import { addFeedShare, deleteFeed, removeFeedShare, setFeedSharing, startHistoricalCrawl, updateFeed } from "@/features/aggregator/actions";
import { aggregatorContext, canEditFeed, canManageFeed, feedFor } from "@/features/aggregator/context";
import { DURATION_LABEL, DURATIONS, ENGINE_LABEL, ENGINES, FREQUENCIES, FREQUENCY_LABEL } from "../../../../../../../../../../modules/aggregator/feed";

export default async function FeedSettings({ params, searchParams }: { params: Promise<{ slug: string; feedId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, feedId } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  if (!canEditFeed(found.access)) redirect(`/aggregator/${feedId}`);
  const { feed } = found;
  const manage = canManageFeed(found.access);
  const history = feed.historyStatus;

  return (
    <>
      <Flash error={query.error} notice={query.notice} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="font-semibold">Collecting</h2>
          <form action={updateFeed} className="space-y-3">
            <input type="hidden" name="feedId" value={feed.id} />
            <div>
              <Label htmlFor="s-name">Name</Label>
              <Input id="s-name" name="name" defaultValue={feed.name} maxLength={120} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="s-frequency">How often</Label>
                <select id="s-frequency" name="frequency" defaultValue={feed.frequency} className="pc-control w-full">
                  {FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="s-engine">Who collects</Label>
                <select id="s-engine" name="engine" defaultValue={feed.engine} className="pc-control w-full">
                  {ENGINES.map((e) => (
                    <option key={e} value={e}>
                      {ENGINE_LABEL[e]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="s-duration">Keep it running</Label>
                <select id="s-duration" name="duration" defaultValue="keep" className="pc-control w-full">
                  <option value="keep">{feed.endsAt ? `Keep: until ${feed.endsAt.toISOString().slice(0, 10)}` : "Keep: indefinitely"}</option>
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d === "date" ? "Until a date (below)" : d === "forever" ? "Indefinitely" : `${DURATION_LABEL[d]} from today`}
                    </option>
                  ))}
                </select>
                <input type="date" name="until" className="pc-control mt-2 w-full" aria-label="Run until (for Until a date)" />
              </div>
              <div>
                <Label htmlFor="s-hour">Daily summary at (Eastern)</Label>
                <select id="s-hour" name="digestHour" defaultValue={String(feed.digestHour)} className="pc-control w-full">
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {`${h}:00`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="scanX" defaultChecked={feed.scanX} /> Scan X (Twitter) with Grok
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="collectCharts" defaultChecked={feed.collectCharts} /> Collect charts and infographics
            </label>
            <Button type="submit">Save</Button>
          </form>
        </section>

        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="font-semibold">Look back in time</h2>
          <p className="text-sm text-muted">A historical crawl searches older articles one week at a time, from the start date up to today, and adds them to the feed.</p>
          {history === "QUEUED" || history === "RUNNING" ? (
            <p className="text-sm">
              Running: back to {feed.historyFrom?.toISOString().slice(0, 10)}, {feed.historyCursor} weeks done.
            </p>
          ) : history === "DONE" ? (
            <p className="text-sm text-muted">The last crawl finished (back to {feed.historyFrom?.toISOString().slice(0, 10)}).</p>
          ) : history === "FAILED" ? (
            <p className="text-sm text-[#b42318]">The last crawl stopped: {feed.historyError ?? "unknown error"}</p>
          ) : null}
          <form action={startHistoricalCrawl} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="feedId" value={feed.id} />
            <div>
              <Label htmlFor="h-window">How far back</Label>
              <select id="h-window" name="window" className="pc-control" defaultValue="90d">
                <option value="30d">30 days</option>
                <option value="90d">90 days</option>
                <option value="1y">1 year</option>
                <option value="">Since a date →</option>
              </select>
            </div>
            <input type="date" name="since" className="pc-control" aria-label="Since" />
            <Button type="submit" variant="secondary">
              Start crawl
            </Button>
          </form>
        </section>

        {manage ? (
          <section className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-4">
            <h2 className="font-semibold">Sharing</h2>
            <form action={setFeedSharing} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="feedId" value={feed.id} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="shareOrg" defaultChecked={feed.visibility === "ORG"} /> Everyone in the organization with the app can view it
              </label>
              <Button type="submit" variant="secondary">
                Save
              </Button>
            </form>
            <ul className="divide-y divide-line text-sm">
              {feed.shares.map((share) => (
                <li key={share.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="pc-break">
                    {share.email} · {share.permission === "edit" ? "can edit" : "can view"}
                  </span>
                  <form action={removeFeedShare}>
                    <input type="hidden" name="feedId" value={feed.id} />
                    <input type="hidden" name="shareId" value={share.id} />
                    <button type="submit" className="min-h-11 text-sm text-[#b42318] hover:underline">
                      Remove
                    </button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={addFeedShare} className="flex flex-wrap gap-2">
              <input type="hidden" name="feedId" value={feed.id} />
              <Input name="email" type="email" placeholder="teammate@company.com" aria-label="Teammate's email" className="min-w-0 flex-1" required />
              <select name="permission" className="pc-control" aria-label="Permission">
                <option value="view">Can view</option>
                <option value="edit">Can edit</option>
              </select>
              <Button type="submit" variant="secondary">
                Share
              </Button>
            </form>
          </section>
        ) : null}

        {manage ? (
          <section className="min-w-0 space-y-3 rounded-xl border border-[#fda29b] bg-white p-4">
            <h2 className="font-semibold">Delete feed</h2>
            <p className="text-sm text-muted">Stops collecting and removes the feed for everyone. What it taught the Content Library stays.</p>
            <form action={deleteFeed} className="flex flex-wrap gap-2">
              <input type="hidden" name="feedId" value={feed.id} />
              <Input name="confirm" placeholder={`Type "${feed.name}"`} aria-label="Type the feed name to confirm" className="min-w-0 flex-1" />
              <Button type="submit" variant="danger">
                Delete feed
              </Button>
            </form>
          </section>
        ) : null}
      </div>
    </>
  );
}
