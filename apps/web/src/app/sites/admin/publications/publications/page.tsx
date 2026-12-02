import { loadPublicationTypes } from "@/features/publication-types/store";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { PUBLICATION_REVIEW_LABELS } from "@/features/publications/auto-map-core";
import { loadMappingReview } from "@/features/publications/auto-map";
import { BulkForm, DirectoryFlash, bulkFormId, directoryBack, quickAddOptions } from "@/features/publications/directory-tools";
import { QuickAdd } from "@/features/publications/quick-add-form";
import { filterRecords, funnelLabel, loadRecordDirectory, parseRecordFilters, setupStatusLabel } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel, plural } from "@/features/publications/ui";

export const metadata = { title: "Publications · Publications" };

const tab = (active: boolean) =>
  `inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold ${active ? "bg-accent text-white" : "border border-line bg-white hover:bg-canvas"}`;

/**
 * Console → Publications → Publications: every publication (pub code) of every publisher, each opening its profile.
 * "Needs mapping" lists publications with no pub code that the publications.auto-map job could not fill, with the
 * codes its lists and Reporting use, then the Reporting affiliates that match no publisher and the Reporting products
 * that match no publication, with their sales-row counts.
 */
export default async function PublicationsDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const types = await loadPublicationTypes();
  const params = await searchParams;
  const filters = parseRecordFilters(params);
  const unmapped = params.unmapped === "1";
  const [data, review] = await Promise.all([loadRecordDirectory(), unmapped ? loadMappingReview() : null]);
  const options = await quickAddOptions(data);
  const back = directoryBack("/publications/publications", params);
  const reviewById = new Map((review?.publications ?? []).map((r) => [r.publicationId, r]));
  const all = filterRecords(data.publications, filters);
  const rows = review ? all.filter((p) => reviewById.has(p.id)) : all;
  const base = (u: boolean) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v && k !== "unmapped") next.set(k, v);
    if (u) next.set("unmapped", "1");
    const s = next.toString();
    return s ? `/publications/publications?${s}` : "/publications/publications";
  };
  return (
    <div>
      <DirectoryFlash params={params} kind="publication" back={back} />
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-3xl text-sm text-muted">Every publication (newsletter, product or service), signified by its pub code. &quot;Setup&quot; shows whether its organization describes it in Publication Setup (the wiki).</p>
        <QuickAdd kind="publication" back={back} options={options} />
      </div>
      <nav aria-label="Publication views" className="mb-3 flex flex-wrap gap-2">
        <Link href={base(false)} aria-current={!unmapped ? "page" : undefined} className={tab(!unmapped)}>All publications</Link>
        <Link href={base(true)} aria-current={unmapped ? "page" : undefined} className={tab(unmapped)}>Needs mapping</Link>
      </nav>
      {unmapped ? (
        <p className="mb-3 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Publications with no pub code that the mapping job could not fill: their lists and Reporting&apos;s sales use no code or several, the code is taken under the same publisher, or the publication&apos;s Publication Setup record has another code (set it there). Open one to set its code. Below: Reporting names that match no record (add the name as an alias on the right record).
        </p>
      ) : null}
      <RecordFilterBar base="/publications/publications" filters={filters} noun="publications" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.publications.length} hidden={{ unmapped: unmapped ? "1" : "" }} />
      {review ? (
        <RecordList
          label="Publications that need mapping"
          empty="Nothing to map. Every publication that matches has a pub code or a clear one is waiting for the job."
          headers={[{ title: "Publication" }, { title: "Publisher" }, { title: "Why" }, { title: "Suggestion" }, { title: "Codes on its lists" }, { title: "Reporting" }, { title: "Lists" }]}
          items={rows.map((p) => {
            const r = reviewById.get(p.id)!;
            return {
              id: p.id,
              href: recordPath.publication(p.id),
              title: p.name,
              sub: feedLabel(p.feed),
              cells: [
                p.publisher.name,
                PUBLICATION_REVIEW_LABELS[r.reason],
                r.suggestion ?? <span className="text-muted">—</span>,
                r.listCodes.length ? r.listCodes.join(", ") : <span className="text-muted">—</span>,
                r.reporting ? `${r.reporting.codes.join(", ")} (${plural(r.reporting.rows, "sale")})` : <span className="text-muted">—</span>,
                <span key="l" className="block max-w-[16rem] truncate">{r.lists.length ? r.lists.join(", ") : "—"}</span>,
              ],
              meta: [p.publisher.name, PUBLICATION_REVIEW_LABELS[r.reason], r.listCodes.length ? `codes ${r.listCodes.join(", ")}` : "", r.reporting ? `Reporting ${r.reporting.codes.join(", ")}` : "", plural(r.lists.length, "list")],
            };
          })}
        />
      ) : (
        <>
        <BulkForm kind="publication" back={back} />
        <RecordList
          label="Publications"
          select={bulkFormId("publication")}
          empty="No publications match. Try a shorter search or clear the filters."
          headers={[{ title: "Publication" }, { title: "Code" }, { title: "Publisher" }, { title: "Brand" }, { title: "Publication type" }, { title: "Setup" }, { title: "Editor" }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
          items={rows.map((p) => ({
            id: p.id,
            href: recordPath.publication(p.id),
            title: p.name,
            // Aliases are not listed here (they are edited on the publication itself); search still matches them.
            sub: feedLabel(p.feed),
            cells: [
              p.code ?? <span className="text-muted">—</span>,
              p.publisher.name,
              p.brand?.name ?? <span className="text-muted">—</span>,
              funnelLabel(p.funnel, types),
              <span key="s" className={p.setupStatus ? "" : "text-muted"}>{setupStatusLabel(p.setupStatus)}</span>,
              p.editor?.name ?? <span className="text-muted">—</span>,
              p.counts.emails.toLocaleString("en-US"),
              p.counts.promos,
            ],
            meta: [p.publisher.name, p.brand?.name ?? "", funnelLabel(p.funnel, types) === "—" ? "" : funnelLabel(p.funnel, types), p.editor ? `Editor ${p.editor.name}` : "", plural(p.counts.emails, "email"), plural(p.counts.promos, "promo")],
            badge: p.code ? <Badge tone="accent">{p.code}</Badge> : undefined,
          }))}
        />
        </>
      )}
      {review ? (
        <>
          <h2 className="mb-2 mt-6 text-base font-semibold">Reporting affiliates with no publisher</h2>
          <p className="mb-3 text-sm text-muted">Names in Reporting&apos;s sales data that match no publisher. Open the right publisher and add the name under &quot;Also called&quot;; the next mapping run uses it. &quot;AF:&quot; means an affiliate.</p>
          <RecordList
            label="Reporting affiliates with no publisher"
            empty="Every Reporting affiliate matches a publisher."
            headers={[{ title: "Affiliate in Reporting" }, { title: "Why" }, { title: "Maybe" }, { title: "Products", right: true }, { title: "Sales rows", right: true }]}
            items={review.affiliates.map((a, i) => ({
              id: `aff-${i}`,
              href: a.suggestion ? recordPath.publisher(a.suggestion.id) : "/publications",
              title: a.affiliate,
              sub: a.isAffiliate ? "Affiliate (AF:)" : undefined,
              cells: [
                a.reason === "ambiguous" ? `Several publishers: ${a.candidates.map((c) => c.name).join(", ")}` : "No publisher has this name or alias",
                a.suggestion?.name ?? <span className="text-muted">—</span>,
                a.products,
                a.rows.toLocaleString("en-US"),
              ],
              meta: [a.suggestion ? `maybe ${a.suggestion.name}` : "", plural(a.products, "product"), plural(a.rows, "sale")],
            }))}
          />
          <h2 className="mb-2 mt-6 text-base font-semibold">Reporting products with no publication</h2>
          <p className="mb-3 text-sm text-muted">Products in Reporting&apos;s sales data whose publisher is known but whose code and name match no publication of that publisher (or several). Add the code or name to the right publication.</p>
          <RecordList
            label="Reporting products with no publication"
            empty="Every Reporting product matches a publication."
            headers={[{ title: "Product in Reporting" }, { title: "Code" }, { title: "Publisher" }, { title: "Why" }, { title: "Sales rows", right: true }]}
            items={review.products.map((r, i) => {
              const publisher = data.publisherOptions.find((o) => o.id === r.publisherId)?.name ?? "";
              return {
                id: `prod-${i}`,
                href: recordPath.publisher(r.publisherId),
                title: r.itemName || r.itemCode,
                sub: r.affiliate,
                cells: [r.itemCode || <span className="text-muted">—</span>, publisher, r.reason === "ambiguous_publication" ? "Matches several publications" : "No publication has this code or name", r.rows.toLocaleString("en-US")],
                meta: [r.itemCode, publisher, plural(r.rows, "sale")],
              };
            })}
          />
        </>
      ) : null}
    </div>
  );
}
