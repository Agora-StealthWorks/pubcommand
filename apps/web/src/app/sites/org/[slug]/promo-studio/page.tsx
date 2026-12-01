import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { listDirectory, parseDirectoryParams } from "@/features/promo-model/directory";
import { PromoDirectory } from "@/features/promo-model/ui/directory-view";
import { promoPage } from "@/features/promos/guard";

/** The Promo Analyzer's landing page: the Promo Directory (one row per promo, Ours or Market). */
export default async function PromoDirectoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const raw = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) {
    if (access.denied === "notfound") notFound();
    return <Denied title={access.denied} />;
  }
  const { ctx, writable } = access;
  const query = parseDirectoryParams(raw);
  const result = await listDirectory({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, ...query });
  const flash = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : undefined);

  return <PromoDirectory query={query} result={result} brandName={ctx.brand.name} writable={writable} error={flash("error")} notice={flash("notice")} />;
}
