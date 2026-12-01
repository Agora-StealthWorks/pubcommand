import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { promoPage } from "@/features/promos/guard";
import { InsightsNav } from "@/features/promos/insights-view";
import { createComparison } from "@/features/promo-model/copy-lab-actions";
import { listComparisons, prefillFromPromo, topPickRecord } from "@/features/promo-model/copy-lab-data";
import { promoScope } from "@/features/promos/record-scope";
import { ComparisonList, HonestLine } from "@/features/promo-model/ui/copy-lab-view";
import { CopyLabNewForm } from "@/features/promo-model/ui/copy-lab-new-form";

/** Copy lab: the brand's comparisons and "New comparison". The admin console re-exports it. */
export default async function CopyLabPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ new?: string; promo?: string; version?: string; error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) return access.denied === "notfound" ? notFound() : <Denied title={access.denied} />;
  const { ctx, writable } = access;
  const showForm = writable && query.new === "1";
  const [rows, record, prefill] = await Promise.all([
    listComparisons(ctx.resolved.id, ctx.brand.id),
    topPickRecord(ctx.resolved.id, ctx.brand.id),
    // In the console, a promo of any organization (its owner's rows); the comparison itself is saved in the console workspace.
    showForm && query.promo
      ? promoScope(ctx, query.promo).then((scope) => (scope ? prefillFromPromo(scope.organizationId, scope.brandId, query.promo!, query.version ?? null, { console: scope.console }) : null))
      : Promise.resolve(null),
  ]);
  return (
    <div className="space-y-5">
      <InsightsNav active="copy-lab" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Copy lab</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Rank two to five versions of the copy for the same product (leads, headlines or whole drafts) before you split-test them. Each one is read blind,
            then a judge ranks them together with the product&apos;s past promos, twice in shuffled order.
          </p>
        </div>
        {writable && !showForm ? (
          <Link href="/promo-studio/copy-lab?new=1" className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white hover:bg-[#1e40af]">
            New comparison
          </Link>
        ) : null}
      </header>
      <Flash error={query.error} notice={query.notice} />
      <HonestLine />
      {showForm ? <CopyLabNewForm action={createComparison} prefill={prefill} /> : null}
      <ComparisonList rows={rows} record={record} />
    </div>
  );
}
