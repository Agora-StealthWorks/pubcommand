import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { PUBLICATION_REVIEW_LABELS } from "@/features/publications/auto-map-core";
import { loadMappingReview } from "@/features/publications/auto-map";
import { filterRecords, funnelLabel, loadRecordDirectory, parseRecordFilters, setupStatusLabel } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel, plural } from "@/features/publications/ui";

export const metadata = { title: "Publications · Publications" };

const tab = (active: boolean) =>
  `inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold ${active ? "bg-accent text-white" : "border border-line bg-white hover:bg-canvas"}`;

/**
 * Console → Publications → Publications: every publication (pub code) of every publisher, each opening its profile.
 * "Needs mapping" lists publications with no pub code that the publications.auto-map job could not fill, with the
 * codes its lists use.
 */
export default async function PublicationsDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = parseRecordFilters(params);
  const unmapped = params.unmapped === "1";
  const [data, review] = await Promise.all([loadRecordDirectory(), unmapped ? loadMappingReview() : null]);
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
      <p className="mb-3 text-sm text-muted">Every publication (newsletter, product or service), signified by its pub code. &quot;Setup&quot; shows whether its organization describes it in Publication Setup (the wiki).</p>
      <nav aria-label="Publication views" className="mb-3 flex flex-wrap gap-2">
        <Link href={base(false)} aria-current={!unmapped ? "page" : undefined} className={tab(!unmapped)}>All publications</Link>
        <Link href={base(true)} aria-current={unmapped ? "page" : undefined} className={tab(unmapped)}>Needs mapping</Link>
      </nav>
      {unmapped ? (
        <p className="mb-3 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Publications with no pub code that the mapping job could not fill: their lists use no code or several, the code is taken under the same publisher, or the publication is in Publication Setup (set the code there). Open one to set its code.
        </p>
      ) : null}
      <RecordFilterBar base="/publications/publications" filters={filters} noun="publications" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.publications.length} hidden={{ unmapped: unmapped ? "1" : "" }} />
      {review ? (
        <RecordList
          label="Publications that need mapping"
          empty="Nothing to map. Every publication that matches has a pub code or a clear one is waiting for the job."
          headers={[{ title: "Publication" }, { title: "Publisher" }, { title: "Why" }, { title: "Suggestion" }, { title: "Codes on its lists" }, { title: "Lists" }]}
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
                <span key="l" className="block max-w-[16rem] truncate">{r.lists.length ? r.lists.join(", ") : "—"}</span>,
              ],
              meta: [p.publisher.name, PUBLICATION_REVIEW_LABELS[r.reason], r.listCodes.length ? `codes ${r.listCodes.join(", ")}` : "", plural(r.lists.length, "list")],
            };
          })}
        />
      ) : (
        <RecordList
          label="Publications"
          empty="No publications match. Try a shorter search or clear the filters."
          headers={[{ title: "Publication" }, { title: "Code" }, { title: "Publisher" }, { title: "Brand" }, { title: "Publication type" }, { title: "Setup" }, { title: "Gurus", right: true }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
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
            meta: [p.publisher.name, p.brand?.name ?? "", funnelLabel(p.funnel) === "—" ? "" : funnelLabel(p.funnel), plural(p.counts.emails, "email"), plural(p.counts.promos, "promo")],
            badge: p.code ? <Badge tone="accent">{p.code}</Badge> : undefined,
          }))}
        />
      )}
    </div>
  );
}
