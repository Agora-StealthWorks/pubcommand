import Link from "next/link";
import { Flash } from "@/components/ui";
import { ispyDb } from "@/features/ispy/db";
import { btnDanger, btnPrimary, btnSm, card, input, Pill, td, th } from "@/features/ispy/console-ui";
import { TableScroll } from "@/components/table-scroll";
import { createFromReviewAction, dismissReviewAction, linkReviewAction, recheckReviewsAction, runLinkRegistryAction } from "@/features/promo-model/registry-review-actions";
import { publicationLabel } from "@/features/promo-model/registry-core";
import { loadRegistryIndex } from "@/features/promo-model/registry-links";

export const metadata = { title: "Publications · Unlinked promo fields" };

const TYPES = { publisher: "Publisher", publication: "Publication", guru: "Guru" } as const;
type EntityType = keyof typeof TYPES;
type Query = { type?: string; status?: string; error?: string; notice?: string };
type Candidate = { id: string; name: string; code?: string | null };

/**
 * Admin → Publications → Unlinked promo fields: promo text (publisher, publication, guru) that did not match exactly
 * one registry record. Link it to a candidate or any record, add the record (it was missing), or dismiss it.
 */
export default async function UnlinkedPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const type = (query.type && query.type in TYPES ? query.type : "") as EntityType | "";
  const status = query.status === "dismissed" || query.status === "linked" ? query.status : "open";
  const filter = new URLSearchParams({ ...(type ? { type } : {}), ...(status !== "open" ? { status } : {}) }).toString();
  const [rows, counts, index] = await Promise.all([
    ispyDb((tx) =>
      tx.registryLinkReview.findMany({
        where: { status, ...(type ? { entityType: type } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 200,
        select: { id: true, entityType: true, rawText: true, candidates: true, status: true, promoId: true, orgId: true, promo: { select: { title: true, publisherRefId: true } } },
      }),
    ),
    ispyDb((tx) => tx.registryLinkReview.groupBy({ by: ["entityType"], where: { status: "open" }, _count: { _all: true } })),
    loadRegistryIndex(),
  ]);
  const orgIds = [...new Set(rows.map((r) => r.orgId).filter((x): x is string => Boolean(x)))];
  const orgs = orgIds.length ? await ispyDb((tx) => tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })) : [];
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const countOf = (t: EntityType) => counts.find((c) => c.entityType === t)?._count._all ?? 0;
  const tabHref = (t: EntityType | "", s = status) => `/publications/unlinked?${new URLSearchParams({ ...(t ? { type: t } : {}), ...(s !== "open" ? { status: s } : {}) }).toString()}`;
  const choices = (entity: EntityType, publisherId: string | null) =>
    entity === "publisher"
      ? index.publishers.filter((p) => p.type !== "GROUP").map((p) => ({ id: p.id, label: p.name }))
      : entity === "publication"
        ? index.publications.filter((p) => !publisherId || p.publisherId === publisherId).map((p) => ({ id: p.id, label: publicationLabel(p) }))
        : index.gurus.filter((g) => !publisherId || g.publisherId === publisherId).map((g) => ({ id: g.id, label: g.name }));

  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Unlinked promo fields</h2>
          <p className="text-sm text-muted">
            Promo text that did not match exactly one record here. Link it, add the missing record, or dismiss it. Promo text never adds a record on its own. A brand&apos;s name links to its publisher, and an old name of a merged publisher links to the one it was merged into: Re-check all (also run every night) links those.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={recheckReviewsAction}>
            <button type="submit" className={btnSm} title="Check every open row again: brand names, old publisher names and records added since link on their own">Re-check all</button>
          </form>
          <form action={runLinkRegistryAction}>
            <button type="submit" className={btnSm}>Link promos now</button>
          </form>
        </div>
      </div>
      <nav className="flex flex-wrap gap-1" aria-label="Filter">
        {(["", "publisher", "publication", "guru"] as const).map((t) => (
          <Link key={t || "all"} href={tabHref(t)} aria-current={t === type ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ${t === type ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`}>
            {t ? `${TYPES[t]}s ${countOf(t)}` : `All ${countOf("publisher") + countOf("publication") + countOf("guru")}`}
          </Link>
        ))}
        <span className="mx-1 self-center text-xs text-muted">·</span>
        {(["open", "linked", "dismissed"] as const).map((s) => (
          <Link key={s} href={tabHref(type, s)} aria-current={s === status ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ${s === status ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`}>
            {s[0]!.toUpperCase() + s.slice(1)}
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <div className={card}>
          <TableScroll>
            <table className="w-full min-w-[56rem]">
              <thead className="border-b border-line bg-canvas">
                <tr>
                  <th className={th}>Text on the promo</th>
                  <th className={th}>Kind</th>
                  <th className={th}>Promo</th>
                  <th className={th}>Candidates</th>
                  <th className={th}>Link to</th>
                  {status === "open" ? <th className={th}>Or</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const entity = r.entityType as EntityType;
                  const candidates = (Array.isArray(r.candidates) ? r.candidates : []) as Candidate[];
                  const options = choices(entity, entity === "publisher" ? null : r.promo.publisherRefId);
                  return (
                    <tr key={r.id}>
                      <td className={`${td} pc-break font-semibold`}>{r.rawText}</td>
                      <td className={td}><Pill>{TYPES[entity] ?? r.entityType}</Pill></td>
                      <td className={`${td} pc-break`}>
                        {r.promo.title}
                        <span className="block text-xs text-muted">{orgName.get(r.orgId ?? "") ?? ""}</span>
                      </td>
                      <td className={td}>
                        {candidates.length ? (
                          <div className="flex flex-col gap-1">
                            {candidates.map((c) => (
                              <form key={c.id} action={linkReviewAction}>
                                <input type="hidden" name="reviewId" value={r.id} />
                                <input type="hidden" name="recordId" value={c.id} />
                                <input type="hidden" name="filter" value={filter} />
                                <button type="submit" className={btnSm} disabled={status !== "open"}>
                                  Link: {c.name}
                                  {c.code ? ` (${c.code})` : ""}
                                </button>
                              </form>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted">No close match</span>
                        )}
                      </td>
                      <td className={td}>
                        {status === "open" ? (
                          <form action={linkReviewAction} className="flex gap-1">
                            <input type="hidden" name="reviewId" value={r.id} />
                            <input type="hidden" name="filter" value={filter} />
                            <label className="sr-only" htmlFor={`rec-${r.id}`}>Record</label>
                            <select id={`rec-${r.id}`} name="recordId" defaultValue="" className={`${input} min-w-[12rem]`}>
                              <option value="">Pick…</option>
                              {options.slice(0, 500).map((o) => (
                                <option key={o.id} value={o.id}>{o.label}</option>
                              ))}
                            </select>
                            <button type="submit" className={btnSm}>Link</button>
                          </form>
                        ) : (
                          <span className="text-xs text-muted">{r.status}</span>
                        )}
                      </td>
                      {status === "open" ? (
                        <td className={td}>
                          <div className="flex flex-wrap gap-1">
                            <form action={createFromReviewAction} className="flex gap-1">
                              <input type="hidden" name="reviewId" value={r.id} />
                              <input type="hidden" name="filter" value={filter} />
                              <input name="name" defaultValue={r.rawText} aria-label="Name" className={`${input} min-w-[9rem]`} />
                              <button type="submit" className={btnPrimary} title={entity === "publisher" ? "Add a publisher with this name" : "Add it under the promo's publisher"}>
                                Create in registry
                              </button>
                            </form>
                            <form action={dismissReviewAction}>
                              <input type="hidden" name="reviewId" value={r.id} />
                              <input type="hidden" name="filter" value={filter} />
                              <button type="submit" className={btnDanger}>Dismiss</button>
                            </form>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
      ) : (
        <p className="text-sm text-muted">{status === "open" ? "Nothing to review: every promo's publisher, publication and gurus are linked (or dismissed)." : `No ${status} rows.`}</p>
      )}
    </div>
  );
}
