import Link from "next/link";
import { Flash } from "@/components/ui";
import { qs } from "@/features/ispy/org-data";
import { LinkedFilters } from "@/features/ispy/org-filters";
import { FeedSwitcher, IspyTypeBadge, KindBadge, SortLink, shortDay } from "@/features/ispy/org-ui";
import { FEED_SORTS, countFeed, feedFacets, listFeed, type FeedQuery, type FeedSort, type Viewer } from "@/features/ispy/read";
import { EMAIL_TYPES, EMAIL_TYPE_LABELS, FEED_LABELS, FEEDS, type Feed } from "../../../../../../../../modules/ispy/index";

export const metadata = { title: "iSpy · Inbox" };

/** "From pubs": every publication's own sends (internal and external); "Affiliate lists": affiliate files. */
const TABS = [
  { key: "pubs", kind: "PUBS", label: "From pubs" },
  { key: "aff", kind: "AFFILIATE", label: "Affiliate lists" },
] as const;

const UUID = /^[0-9a-f-]{36}$/i;
const uuid = (value: string | undefined) => (value && UUID.test(value) ? value : undefined);

/**
 * Admin → iSpy → Inbox: the organizations' iSpy feed for staff. Staff see every feed and every
 * publisher (nothing hidden), so there is no "internal to you": internal and external sends share
 * the From pubs tab, each row labelled. Rows open the console's email page (type fixes, routing).
 */
export default async function IspyInboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const search = await searchParams;
  const feed: Feed = (FEEDS as readonly string[]).includes(search.feed ?? "") ? (search.feed as Feed) : "FINPUB";
  const viewer: Viewer = { orgId: null, feeds: [feed] };
  const tab = TABS.find((t) => t.key === search.tab) ?? TABS[0];
  const sort = (FEED_SORTS as readonly string[]).includes(search.sort ?? "") ? (search.sort as FeedSort) : "date";
  const dir = search.dir === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(search.page) || 1);
  const when = search.when ?? "30";
  const from = when === "all" ? null : new Date(Date.now() - Number(when === "7" || when === "90" ? when : 30) * 86_400_000);
  const sel = { publisherId: uuid(search.publisher), publicationId: uuid(search.publication), listId: uuid(search.list), guruId: uuid(search.guru) };
  const query: FeedQuery = { ...sel, kind: tab.kind, type: search.type || null, q: search.q || null, from, resentOnly: search.resent === "1", sort, dir, page, pageSize: 50 };
  const [result, pubs, aff, facets] = await Promise.all([
    listFeed(viewer, query),
    countFeed(viewer, { ...query, kind: "PUBS" }),
    countFeed(viewer, { ...query, kind: "AFFILIATE" }),
    feedFacets(viewer, sel),
  ]);
  const counts = { pubs, aff };

  const feedParam = feed === "FINPUB" ? undefined : feed;
  const base = {
    feed: feedParam,
    tab: tab.key === "pubs" ? undefined : tab.key,
    publisher: sel.publisherId,
    publication: sel.publicationId,
    list: sel.listId,
    guru: sel.guruId,
    type: search.type,
    when: when === "30" ? undefined : when,
    q: search.q,
    resent: search.resent,
  };
  const sortHref = (column: string, nextDir: "asc" | "desc") => `/ispy/inbox${qs({ ...base, sort: column === "date" ? undefined : column, dir: nextDir === "desc" ? undefined : nextDir })}`;
  const pageHref = (n: number) => `/ispy/inbox${qs({ ...base, sort: sort === "date" ? undefined : sort, dir: dir === "desc" ? undefined : dir, page: n > 1 ? n : undefined })}`;
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const rowHref = (id: string) => `/ispy/mail/${id}`;

  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">The {FEED_LABELS[feed]} feed: every email publishers and affiliate lists sent to iSpy&apos;s inboxes. Open one to fix its type.</p>
        <FeedSwitcher base="/ispy/inbox" feed={feed} />
      </div>
      <Flash error={search.error} notice={search.notice} />
      <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-white">
        <div role="tablist" aria-label="Who sent it" className="flex flex-wrap gap-1 border-b border-line px-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              role="tab"
              aria-selected={t.key === tab.key}
              href={`/ispy/inbox${qs({ ...base, tab: t.key === "pubs" ? undefined : t.key, page: undefined })}`}
              className={`-mb-px inline-flex min-h-11 items-center gap-2 border-b-[3px] px-3 text-sm font-bold ${t.key === tab.key ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {t.label} <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">{counts[t.key].toLocaleString("en-US")}</span>
            </Link>
          ))}
        </div>

        <LinkedFilters
          action="/ispy/inbox"
          hidden={{ feed: feedParam, tab: base.tab, sort: sort === "date" ? undefined : sort, dir: dir === "desc" ? undefined : dir }}
          publishers={facets.publishers}
          publications={facets.publications}
          lists={facets.lists}
          gurus={facets.gurus}
          values={{ ...sel, type: search.type, when, q: search.q, resent: search.resent }}
          types={EMAIL_TYPES.map((t) => ({ value: t, label: EMAIL_TYPE_LABELS[t] }))}
        />

        {tab.kind === "AFFILIATE" ? (
          <p className="border-b border-line bg-[#f7f4ff] px-4 py-3 text-sm text-ink">Affiliate files (MarketBeat and others) mail other publishers&apos; offers. Each send is credited to the advertiser on its landing page.</p>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-[76px]" />
              <col className="w-[120px]" />
              <col className="w-[210px]" />
              <col />
              <col className="w-[72px]" />
            </colgroup>
            <thead className="border-b border-line bg-[#fafbfc] text-left">
              <tr>
                <th scope="col" className="px-3">
                  <SortLink label="Date" column="date" sort={sort} dir={dir} href={sortHref} />
                </th>
                <th scope="col" className="px-3">
                  <SortLink label="Type" column="type" sort={sort} dir={dir} href={sortHref} />
                </th>
                <th scope="col" className="px-3">
                  <SortLink label="Sender" column="sender" sort={sort} dir={dir} href={sortHref} />
                </th>
                <th scope="col" className="px-3">
                  <SortLink label="Subject" column="subject" sort={sort} dir={dir} href={sortHref} />
                </th>
                <th scope="col" className="px-3 text-right">
                  <SortLink label="Seen" column="seen" sort={sort} dir={dir} href={sortHref} align="right" />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    No emails match. Try the other tab, a wider date range or fewer filters.
                  </td>
                </tr>
              ) : (
                result.rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-[#f8f9fb]">
                    <td className="px-3 py-3 text-xs text-muted">
                      <Link href={rowHref(row.id)} className="block">
                        {shortDay(row.receivedAt)}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <IspyTypeBadge type={row.emailType} />
                        {tab.kind === "PUBS" ? <KindBadge kind={row.kind} /> : null}
                      </div>
                    </td>
                    <td className="min-w-0 px-3 py-3">
                      <span className="pc-break block font-semibold text-ink">{row.publisher ?? row.fromName ?? row.fromAddress}</span>
                      <span className="pc-break block text-xs text-muted">
                        {row.list ?? (row.routeStatus === "CANDIDATE" ? "new list, awaiting approval" : "unsorted")}
                        {row.advertiser && row.advertiser !== row.publisher ? ` → ${row.advertiser}` : ""}
                      </span>
                    </td>
                    <td className="min-w-0 px-3 py-3">
                      <Link href={rowHref(row.id)} className="pc-break block font-semibold text-ink hover:underline">
                        “{row.subject}”
                      </Link>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {row.isNewPromo && row.promoId ? <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white">New promo</span> : null}
                        {row.reuse ? <span className="rounded-full bg-[#fff1c2] px-2 py-0.5 text-xs font-semibold text-[#6b4700]">↻ {row.reuse}</span> : null}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-ink">{row.seen}×</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm">
          <span className="text-muted">
            {result.total.toLocaleString("en-US")} email{result.total === 1 ? "" : "s"} · page {page} of {pages}
          </span>
          <span className="flex gap-3">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="text-accent underline">
                ← Previous
              </Link>
            ) : null}
            {page < pages ? (
              <Link href={pageHref(page + 1)} className="text-accent underline">
                Next →
              </Link>
            ) : null}
          </span>
        </div>
      </section>
    </div>
  );
}
