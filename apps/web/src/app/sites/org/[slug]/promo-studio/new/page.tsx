import { aiConfigured } from "@pubcommand/ai";
import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { createPromo, suggestReportingCodes } from "@/features/promos/actions";
import { PromoDetailsFields } from "@/features/promos/details-fields";
import { getPickerOptions } from "@/features/pubsetup/read";
import { promoPage } from "@/features/promos/guard";
import { InsightsNav } from "@/features/promos/insights-view";
import { loadRegistryIndex, newPromoPickerData, orgRegistry } from "@/features/promo-model/registry-links";
import { NewPromoRegistryFields } from "@/features/promo-model/ui/new-promo-registry";

export default async function NewPromoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) {
    if (access.denied === "notfound") notFound();
    return <Denied title={access.denied} />;
  }
  const { ctx, writable } = access;
  const picks = ctx.brand && writable ? { publishers: [ctx.brand.name], ...(await getPickerOptions(ctx.resolved.id, ctx.brand.id)) } : undefined;
  // Every new promo needs its publisher and a guru from the Publications registry (as this organization may see it).
  const registry = writable ? newPromoPickerData(orgRegistry(await loadRegistryIndex(), ctx.resolved.id)) : null;

  return (
    <div>
      <InsightsNav active="new" />
      <div className="max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight">Promo Analyzer</h1>
        <p className="mt-1 text-sm text-muted">
          Upload a sales letter, VSL or webinar script for {ctx.brand?.name}. You watch the review being written: headline
          and 4 U&apos;s, outline, 16-Word Sales Letter, offer, tease and promo facts. Then the Promo Model predicts, blind, how it
          will pull (Low, Middle or High). It finishes even if you close the tab, and each review teaches this brand&apos;s Brain.
        </p>
        <div className="mt-4">
          <Flash error={query.error} notice={query.notice} />
          {!aiConfigured() ? (
            <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
              The AI key is not set yet, so uploads are saved but not analyzed. Add <code>OPENROUTER_API_KEY</code> in Railway,
              then press Re-analyze on each promo.
            </p>
          ) : null}
        </div>
        {writable ? (
          <form action={createPromo} className="space-y-5 rounded-xl border border-line bg-white p-5">
            <div>
              <Label htmlFor="promo-file">Promo file</Label>
              <input
                id="promo-file"
                name="file"
                type="file"
                accept=".docx,.pdf,.txt,.md"
                className="mt-1 block w-full rounded-md border border-dashed border-line bg-canvas px-3 py-6 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white"
              />
              <p className="mt-1 text-xs text-muted">.docx or .pdf up to 50 MB. Scanned PDFs are read by the AI.</p>
            </div>
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-accent">…or paste the copy</summary>
              <Textarea name="pasted" rows={10} className="mt-2" placeholder="Paste the full promo copy" />
            </details>
            {registry ? <NewPromoRegistryFields data={registry} suggestCodes={suggestReportingCodes} /> : null}
            <div>
              <Label htmlFor="promo-title">Title</Label>
              <Input id="promo-title" name="title" maxLength={200} placeholder="Defaults to the file name" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="bucket">Front-end or back-end</Label>
                <select id="bucket" name="bucket" defaultValue="" className="pc-control mt-1 w-full">
                  <option value="">From the promo type</option>
                  <option value="front_end">Front-end</option>
                  <option value="back_end">Back-end</option>
                </select>
              </div>
              <div>
                <Label htmlFor="mailMonth">Planned mail month</Label>
                <Input id="mailMonth" name="mailMonth" type="month" />
              </div>
            </div>
            <p className="-mt-3 text-xs text-muted">
              Optional. The creative code links the promo to its Reporting sales (its results and Mail date) and its product; front-end or back-end and the planned mail month let the
              Promo Model predict how it will pull. Predicting reads about 150,000 tokens and takes a few minutes.
            </p>
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-accent">Details (optional — the AI fills blanks)</summary>
              <div className="mt-3">
                <PromoDetailsFields options={picks} hideRunAndCode />
              </div>
            </details>
            <Button type="submit" className="w-full sm:w-auto">
              Upload and analyze
            </Button>
          </form>
        ) : (
          <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">You can view reviews but not upload. Ask an admin for promo.write.</p>
        )}
      </div>
    </div>
  );
}
