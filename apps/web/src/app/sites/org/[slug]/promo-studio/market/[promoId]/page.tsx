import { notFound, redirect } from "next/navigation";
import { Denied } from "@/components/ui";
import { loadMarketPromoView } from "@/features/promo-model/market";
import { PromoRecord, resolveRecordTab } from "@/features/promo-model/ui/promo-record";
import { promoPage } from "@/features/promos/guard";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { capturedVideoFor, VideoPlayer } from "@/features/intel/video-player";

/** Market promos are read-only here: the record's forms are never shown, so these never post. */
async function readOnly(): Promise<void> {
  "use server";
}

/** A market promo (captured by PubCommand staff), read-only for every organization with Promo Analyzer access (the console opens the full record). */
export default async function MarketPromoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; promoId: string }>;
  searchParams: Promise<{ tab?: string; version?: string; filter?: string }>;
}) {
  const { slug, promoId } = await params;
  const query = await searchParams;
  const access = await promoPage(slug, "promo.read");
  if ("denied" in access) return access.denied === "notfound" ? notFound() : <Denied title={access.denied} />;
  // The console opens every market promo with full controls on the promo record page.
  if (access.ctx.resolved.slug === CONSOLE_ORG_SLUG) redirect(`/promo-studio/${encodeURIComponent(promoId)}${query.version ? `?version=${encodeURIComponent(query.version)}` : ""}`);
  // Organizations read only the market promos shown to all organizations.
  const market = await loadMarketPromoView(promoId, query.version, { viewerOrgId: access.ctx.resolved.id });
  if (!market) notFound();
  const { tab } = resolveRecordTab(query.tab);
  const video = await capturedVideoFor(promoId, null);
  const actions = { addDraft: readOnly, scoreNow: readOnly, updateBreakdown: readOnly, setPromoModelFields: readOnly };

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-muted">Captured by the PubCommand team from another company's marketing · read-only</p>
      {video ? (
        <details className="rounded-xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold">Watch the video</summary>
          <div className="mt-3">
            <VideoPlayer embed={video.embed} pageUrl={video.pageUrl} title={market.title} />
          </div>
        </details>
      ) : null}
      <PromoRecord
        view={market.view}
        title={market.title}
        basePath={`/promo-studio/market/${promoId}`}
        // Review, Results and More hold the owner's private panels: not shown for market promos.
        tab={tab === "review" || tab === "results" || tab === "more" ? "breakdown" : tab}
        query={{ version: query.version, filter: query.filter }}
        writable={false}
        actions={actions}
        downloadHref={null}
        copyLabHref={null}
        chips={
          <>
            {market.publisher ? <span>· {market.publisher}</span> : null}
            {market.gurus.length ? <span>· {market.gurus.join(", ")}</span> : null}
          </>
        }
        panels={{}}
      />
    </div>
  );
}
