import { BulkForm, DirectoryFlash, bulkFormId, directoryBack, quickAddOptions } from "@/features/publications/directory-tools";
import { QuickAdd } from "@/features/publications/quick-add-form";
import { filterRecords, loadRecordDirectory, parseRecordFilters } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel, plural } from "@/features/publications/ui";

export const metadata = { title: "Publications · Brands" };

/**
 * Console → Publications → Brands: every brand (franchise) of every publisher, each opening its profile. "+ Add brand"
 * adds one without going into Manage; tick rows to remove several at once (with Undo).
 */
export default async function BrandsDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = parseRecordFilters(params);
  const data = await loadRecordDirectory();
  const options = await quickAddOptions(data);
  const rows = filterRecords(data.brands, filters);
  const back = directoryBack("/publications/brands", params);
  return (
    <div>
      <DirectoryFlash params={params} kind="brand" back={back} />
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-3xl text-sm text-muted">Brands (franchises) inside publishers, like Monument Traders Alliance in The Oxford Group. A brand linked to PubCommand is that organization&apos;s brand.</p>
        <QuickAdd kind="brand" back={back} options={options} />
      </div>
      <RecordFilterBar base="/publications/brands" filters={filters} noun="brands" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.brands.length} />
      <BulkForm kind="brand" back={back} />
      <RecordList
        label="Brands"
        select={bulkFormId("brand")}
        empty="No brands match. Try a shorter search or clear the filters."
        headers={[{ title: "Brand" }, { title: "Publisher" }, { title: "Organization" }, { title: "Publications", right: true }, { title: "Gurus", right: true }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
        items={rows.map((b) => ({
          id: b.id,
          href: recordPath.brand(b.id),
          title: b.name,
          sub: [feedLabel(b.feed), b.aliases.length ? `also ${b.aliases.join(", ")}` : null, b.codes.length ? b.codes.slice(0, 6).join(", ") : null].filter(Boolean).join(" · "),
          cells: [b.publisher.name, b.org ? b.org.name : <span className="text-muted">—</span>, b.counts.publications, b.counts.gurus, b.counts.emails.toLocaleString("en-US"), b.counts.promos],
          meta: [b.publisher.name, plural(b.counts.publications, "publication"), plural(b.counts.emails, "email"), plural(b.counts.promos, "promo")],
        }))}
      />
    </div>
  );
}
