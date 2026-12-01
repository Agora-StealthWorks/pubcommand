import { Badge } from "@pubcommand/ui";
import { filterRecords, loadRecordDirectory, parseRecordFilters } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel, typeLabel, plural } from "@/features/publications/ui";

export const metadata = { title: "Publications · Publishers" };

/** Console → Publications → Publishers: every publisher in every feed, each opening its profile. */
export default async function PublishersDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseRecordFilters(await searchParams);
  const data = await loadRecordDirectory();
  const rows = filterRecords(data.publishers, filters);
  return (
    <div>
      <p className="mb-3 text-sm text-muted">Every publisher, in every feed. Open one to see its organization, brands, publications, gurus, emails and promos.</p>
      <RecordFilterBar base="/publications/publishers" filters={{ ...filters, publisher: "" }} noun="publishers" feeds={data.feeds} types={data.types} shown={rows.length} total={data.publishers.length} />
      <RecordList
        label="Publishers"
        empty="No publishers match. Try a shorter search or clear the filters."
        headers={[{ title: "Publisher" }, { title: "Type" }, { title: "Organization" }, { title: "Brands", right: true }, { title: "Publications", right: true }, { title: "Gurus", right: true }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
        items={rows.map((p) => ({
          id: p.id,
          href: recordPath.publisher(p.id),
          title: p.name,
          sub: [feedLabel(p.feed), p.parent ? `in ${p.parent.name}` : null, p.codes.length ? p.codes.slice(0, 6).join(", ") + (p.codes.length > 6 ? "…" : "") : null].filter(Boolean).join(" · "),
          cells: [
            typeLabel(p.type),
            p.org ? p.org.name : <span className="text-muted">—</span>,
            p.counts.brands,
            p.counts.publications,
            p.counts.gurus,
            p.counts.emails.toLocaleString("en-US"),
            p.counts.promos,
          ],
          meta: [typeLabel(p.type), plural(p.counts.publications, "publication"), plural(p.counts.gurus, "guru"), plural(p.counts.emails, "email"), plural(p.counts.promos, "promo")],
          badge: p.org ? <Badge tone="ok">{p.org.name}</Badge> : undefined,
        }))}
      />
    </div>
  );
}
