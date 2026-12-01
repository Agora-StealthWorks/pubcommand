import { Badge } from "@pubcommand/ui";
import { filterRecords, funnelLabel, loadRecordDirectory, parseRecordFilters, setupStatusLabel } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel } from "@/features/publications/ui";

export const metadata = { title: "Publications · Publications" };

/** Console → Publications → Publications: every publication (pub code) of every publisher, each opening its profile. */
export default async function PublicationsDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseRecordFilters(await searchParams);
  const data = await loadRecordDirectory();
  const rows = filterRecords(data.publications, filters);
  return (
    <div>
      <p className="mb-3 text-sm text-muted">Every publication (newsletter, product or service), signified by its pub code. &quot;Setup&quot; shows whether its organization describes it in Publication Setup (the wiki).</p>
      <RecordFilterBar base="/publications/publications" filters={filters} noun="publications" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.publications.length} />
      <RecordList
        label="Publications"
        empty="No publications match. Try a shorter search or clear the filters."
        headers={[{ title: "Publication" }, { title: "Code" }, { title: "Publisher" }, { title: "Brand" }, { title: "Funnel" }, { title: "Setup" }, { title: "Gurus", right: true }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
        items={rows.map((p) => ({
          id: p.id,
          href: recordPath.publication(p.id),
          title: p.name,
          sub: [feedLabel(p.feed), p.aliases.length ? `also ${p.aliases.join(", ")}` : null].filter(Boolean).join(" · "),
          cells: [
            p.code ?? <span className="text-muted">—</span>,
            p.publisher.name,
            p.brand?.name ?? <span className="text-muted">—</span>,
            funnelLabel(p.funnel),
            <span key="s" className={p.setupStatus ? "" : "text-muted"}>{setupStatusLabel(p.setupStatus)}</span>,
            p.counts.gurus,
            p.counts.emails.toLocaleString("en-US"),
            p.counts.promos,
          ],
          meta: [p.publisher.name, p.brand?.name ?? "", funnelLabel(p.funnel) === "—" ? "" : funnelLabel(p.funnel), `${p.counts.emails.toLocaleString("en-US")} emails`, `${p.counts.promos} promos`],
          badge: p.code ? <Badge tone="accent">{p.code}</Badge> : undefined,
        }))}
      />
    </div>
  );
}
