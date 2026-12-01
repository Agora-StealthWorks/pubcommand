import Link from "next/link";
import { GURU_REVIEW_LABELS } from "@/features/publications/auto-map-core";
import { loadMappingReview } from "@/features/publications/auto-map";
import { GURU_ROLE_LABELS } from "@/features/publications/guru-roles";
import { filterGurus, filterRecords, loadRecordDirectory, parseGuruFilters, parseRecordFilters } from "@/features/publications/records";
import { recordPath } from "@/features/publications/urls";
import { RecordFilterBar, RecordList, feedLabel, plural } from "@/features/publications/ui";

export const metadata = { title: "Publications · Gurus" };

const tab = (active: boolean) =>
  `inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold ${active ? "bg-accent text-white" : "border border-line bg-white hover:bg-canvas"}`;

/**
 * Console → Publications → Gurus: the editors of every publication, each opening its profile. Contributor-only gurus
 * (support staff in emails) are hidden unless "Show contributors" is on. "Needs mapping" lists gurus the
 * publications.auto-map job could not give a publisher, with its evidence. Editing is under Manage gurus.
 */
export default async function GurusDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = parseRecordFilters(params);
  const gf = parseGuruFilters(params);
  const [data, review] = await Promise.all([loadRecordDirectory(), gf.unmapped ? loadMappingReview() : null]);
  const reviewById = new Map((review?.gurus ?? []).map((r) => [r.guruId, r]));
  const checkById = new Map((review?.toCheck ?? []).map((r) => [r.guruId, r.source]));
  const needs = review ? new Set([...reviewById.keys(), ...checkById.keys()]) : undefined;
  const rows = filterGurus(filterRecords(data.gurus, filters), gf, needs);
  const hiddenContributors = gf.contributors || gf.role === "contributor" ? 0 : filterGurus(filterRecords(data.gurus, filters), { ...gf, contributors: true }, needs).length - rows.length;
  const qs = (change: Record<string, string>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v) next.set(k, v);
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    return s ? `/publications/gurus?${s}` : "/publications/gurus";
  };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-3xl text-sm text-muted">
          Editors (a publication&apos;s main guru), the publications they write for, their emails and their promos. Contributors are support staff who sometimes appear in emails; they are listed on each publication.
        </p>
        <Link href="/publications/manage/gurus" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          Add or edit gurus
        </Link>
      </div>
      <nav aria-label="Guru views" className="mb-3 flex flex-wrap gap-2">
        <Link href={qs({ unmapped: "" })} aria-current={!gf.unmapped ? "page" : undefined} className={tab(!gf.unmapped)}>All gurus</Link>
        <Link href={qs({ unmapped: "1" })} aria-current={gf.unmapped ? "page" : undefined} className={tab(gf.unmapped)}>Needs mapping</Link>
        <span className="mx-1 hidden w-px bg-line md:block" aria-hidden />
        {(["", "editor", "contributor"] as const).map((r) => (
          <Link key={r || "any"} href={qs({ role: r })} aria-current={gf.role === r ? "page" : undefined} className={tab(gf.role === r)}>
            {r ? GURU_ROLE_LABELS[r] : "Any role"}
          </Link>
        ))}
        <Link href={qs({ contributors: gf.contributors ? "" : "1" })} className={tab(gf.contributors)}>{gf.contributors ? "Hide contributors" : "Show contributors"}</Link>
      </nav>
      {gf.unmapped ? (
        <p className="mb-3 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Gurus the mapping job could not give a publisher (a tie, too few links, no links, or a suggestion its links contradict), and publishers it set that no one has confirmed yet. Open a guru to confirm it, or pick its publisher in Manage gurus.
        </p>
      ) : null}
      <RecordFilterBar base="/publications/gurus" filters={filters} noun="gurus" publishers={data.publisherOptions} feeds={data.feeds} types={data.types} shown={rows.length} total={data.gurus.length} hidden={{ role: gf.role, contributors: gf.contributors ? "1" : "", unmapped: gf.unmapped ? "1" : "" }} />
      {hiddenContributors > 0 ? (
        <p className="border-x border-line bg-white px-3 pb-2 text-xs text-muted">
          {plural(hiddenContributors, "contributor")} hidden. <Link href={qs({ contributors: "1" })} className="font-semibold text-accent hover:underline">Show contributors</Link>
        </p>
      ) : null}
      {review ? (
        <RecordList
          label="Gurus that need mapping"
          empty="Nothing to map. Every guru that matches has a confirmed publisher."
          headers={[{ title: "Guru" }, { title: "Why" }, { title: "Suggestion" }, { title: "Links per publisher" }, { title: "Lists" }]}
          items={rows.map((g) => {
            const r = reviewById.get(g.id);
            const check = checkById.get(g.id);
            const why = r ? GURU_REVIEW_LABELS[r.reason] : `Set by mapping (${check === "curated" ? "curated" : "links"}): check`;
            const suggestion = r?.suggestion ? `${r.suggestion.name} (${r.suggestion.source === "curated" ? "curated" : "most links"})` : check ? g.publisher?.name ?? "—" : "—";
            const evidence = r?.evidence.length ? r.evidence.map((e) => `${e.name} ${e.links}${e.editorLinks ? ` (${e.editorLinks} editor)` : ""}`).join(" · ") : "—";
            const lists = r?.lists.length ? `${r.lists.slice(0, 4).join(", ")}${r.lists.length > 4 ? ` +${r.lists.length - 4}` : ""}` : "—";
            return {
              id: g.id,
              href: recordPath.guru(g.id),
              title: g.name,
              sub: [feedLabel(g.feed), g.contributorOnly ? "contributor only" : null].filter(Boolean).join(" · "),
              cells: [why, suggestion, <span key="e" className="block max-w-[22rem]">{evidence}</span>, <span key="l" className="block max-w-[16rem] truncate">{lists}</span>],
              meta: [why, suggestion === "—" ? "" : `Suggested: ${suggestion}`, evidence === "—" ? "" : evidence],
            };
          })}
        />
      ) : (
        <RecordList
          label="Gurus"
          empty="No gurus match. Try a shorter search or clear the filters."
          headers={[{ title: "Guru" }, { title: "Publisher" }, { title: "Editor of" }, { title: "Contributor to" }, { title: "Emails", right: true }, { title: "Promos", right: true }]}
          items={rows.map((g) => {
            const editorOf = g.publications.filter((p) => p.role === "editor");
            const contributorTo = g.publications.filter((p) => p.role !== "editor");
            const names = (list: { name: string }[]) => (list.length ? <span className="block max-w-[18rem] truncate">{list.map((p) => p.name).join(", ")}</span> : <span className="text-muted">—</span>);
            const check = g.publisher && (g.publisherSource === "auto" || g.publisherSource === "curated");
            return {
              id: g.id,
              href: recordPath.guru(g.id),
              title: g.name,
              sub: [feedLabel(g.feed), g.contributorOnly ? "contributor only" : null, g.aliases.length ? `also ${g.aliases.join(", ")}` : null].filter(Boolean).join(" · "),
              cells: [
                g.publisher ? <span key="p">{g.publisher.name}{check ? <span className="ml-1 text-xs text-[#b54708]">(check)</span> : null}</span> : <span className="text-muted">—</span>,
                names(editorOf),
                names(contributorTo),
                g.counts.emails.toLocaleString("en-US"),
                g.counts.promos,
              ],
              meta: [g.publisher?.name ?? "", editorOf.length ? `editor of ${editorOf.length}` : "", plural(g.counts.emails, "email"), plural(g.counts.promos, "promo")],
            };
          })}
        />
      )}
    </div>
  );
}
