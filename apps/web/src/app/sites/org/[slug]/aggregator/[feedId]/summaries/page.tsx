import { notFound } from "next/navigation";
import { aggregatorContext, feedFor } from "@/features/aggregator/context";
import { digestsTab } from "@/features/aggregator/data";

export default async function FeedSummaries({ params }: { params: Promise<{ slug: string; feedId: string }> }) {
  const { slug, feedId } = await params;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  const digests = await digestsTab(context.viewer, found.feed);
  const hour = found.feed.digestHour;
  if (!digests.length) {
    return <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">No summaries yet. Each day at {hour}:00 Eastern the AI writes one from the day&apos;s new articles.</p>;
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Written each day at {hour}:00 Eastern from the articles added since the last summary. Change the hour in Settings.</p>
      {digests.map((digest) => (
        <section key={digest.id} className="rounded-xl border border-line bg-white p-4">
          <h2 className="font-semibold">
            {digest.day} <span className="text-xs font-normal text-muted">· {digest.articleIds.length} articles</span>
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm">{digest.summary}</p>
        </section>
      ))}
    </div>
  );
}
