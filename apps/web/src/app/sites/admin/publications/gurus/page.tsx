import Link from "next/link";
import { filterRecords, loadRecordDirectory, parseRecordFilters } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel } from "@/features/publications/ui";

export const metadata = { title: "Publications · Gurus" };

/** Console → Publications → Gurus: every guru in every feed, each opening its profile. Editing is under Manage gurus. */
export default async function GurusDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseRecordFilters(await searchParams);
  const data = await loadRecordDirectory();
  const rows = filterRecords(data.gurus, filters);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-muted">Editors and voices, the publications they write for, their emails and their promos. Emails count the mail on their lists.</p>
        <Link href="/publications/manage/gurus" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          Add or edit gurus
        </Link>
      </div>
      <RecordFilterBar base="/publications/gurus" filters={filters} noun="gurus" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.gurus.length} />
      <RecordList
        label="Gurus"
        empty="No gurus match. Try a shorter search or clear the filters."
        headers={[{ title: "Guru" }, { title: "Publisher" }, { title: "Publications" }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
        items={rows.map((g) => ({
          id: g.id,
          href: recordPath.guru(g.id),
          title: g.name,
          sub: [feedLabel(g.feed), g.aliases.length ? `also ${g.aliases.join(", ")}` : null].filter(Boolean).join(" · "),
          cells: [
            g.publisher?.name ?? <span className="text-muted">—</span>,
            g.publications.length ? <span className="block max-w-[20rem] truncate">{g.publications.map((p) => p.name).join(", ")}</span> : <span className="text-muted">—</span>,
            g.counts.emails.toLocaleString("en-US"),
            g.counts.promos,
          ],
          meta: [g.publisher?.name ?? "", `${g.counts.publications} publications`, `${g.counts.emails.toLocaleString("en-US")} emails`, `${g.counts.promos} promos`],
        }))}
      />
    </div>
  );
}
