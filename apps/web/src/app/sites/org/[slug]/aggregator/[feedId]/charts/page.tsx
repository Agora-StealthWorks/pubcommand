import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { aggregatorContext, feedFor } from "@/features/aggregator/context";
import { chartsTab } from "@/features/aggregator/data";

export default async function FeedCharts({ params }: { params: Promise<{ slug: string; feedId: string }> }) {
  const { slug, feedId } = await params;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  const assets = await chartsTab(context.viewer, found.feed);
  if (!assets.length) {
    return (
      <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">
        {found.feed.collectCharts ? "No charts yet. Charts and infographics found in this feed's articles appear here, with a description." : "Chart collection is off for this feed. Turn it on in Settings."}
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {assets.map((asset) => (
        <li key={asset.id} className="rounded-xl border border-line bg-white p-3">
          <a href={`/aggregator/asset/${asset.id}`} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/aggregator/asset/${asset.id}`} alt={asset.caption || asset.description.slice(0, 120)} className="aspect-video w-full rounded object-contain bg-canvas" loading="lazy" />
          </a>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge>{asset.kind === "infographic" ? "Infographic" : "Chart"}</Badge>
            {asset.tickers.slice(0, 3).map((t) => (
              <Badge key={t} tone="accent">
                ${t}
              </Badge>
            ))}
          </div>
          <p className="mt-1 line-clamp-3 text-sm">{asset.description || asset.caption}</p>
          <Link href={`/aggregator/${feedId}?a=${asset.article.id}`} className="pc-break mt-1 block text-xs text-accent hover:underline">
            From: {asset.article.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}
