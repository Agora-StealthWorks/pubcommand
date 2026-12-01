import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { promoPage } from "@/features/promos/guard";
import { InsightsNav } from "@/features/promos/insights-view";
import { recordSplitTestWinner, rerunComparison } from "@/features/promo-model/copy-lab-actions";
import { loadComparison } from "@/features/promo-model/copy-lab-data";
import { ComparisonResult } from "@/features/promo-model/ui/copy-lab-view";

/** One Copy lab comparison: progress while it runs, then the ranked variants. The admin console re-exports it. */
export default async function CopyLabComparisonPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug, id } = await params;
  const query = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) return access.denied === "notfound" ? notFound() : <Denied title={access.denied} />;
  const { ctx, writable } = access;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadComparison(ctx.resolved.id, ctx.brand.id, id);
  if (!data) notFound();
  return (
    <div className="space-y-5">
      <InsightsNav active="copy-lab" />
      <Flash error={query.error} notice={query.notice} />
      <ComparisonResult data={data} writable={writable} actions={{ record: recordSplitTestWinner, rerun: rerunComparison }} />
    </div>
  );
}
