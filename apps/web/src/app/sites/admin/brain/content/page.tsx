import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { Denied } from "@/components/ui";
import { libraryCounts, searchContentLibrary, type LibraryKind } from "@/features/aggregator/library";
import { brainStaff } from "@/features/main-brain/staff";

export const dynamic = "force-dynamic";

const PAGE = 60;
/** Paging stops here; narrow the search to reach older notes. */
const MAX_PAGE = 50;

const KINDS: { id: LibraryKind; label: string }[] = [
  { id: "article", label: "Articles" },
  { id: "voice", label: "Voice samples" },
  { id: "digest", label: "Daily summaries" },
  { id: "chart", label: "Charts" },
];

/**
 * The Content Library: what Content Aggregator feeds have learned, kept apart from the Master Brain and from every
 * organization and brand (no attribution), for future content-generation tools. Read-only here.
 */
export default async function ContentLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; ticker?: string; since?: string; until?: string; page?: string }> }) {
  const query = await searchParams;
  if (!(await brainStaff())) return <Denied />;
  const kind = KINDS.some((k) => k.id === query.kind) ? (query.kind as LibraryKind) : null;
  const ticker = /^[A-Za-z0-9.]{1,10}$/.test(query.ticker ?? "") ? query.ticker!.toUpperCase() : null;
  const q = (query.q ?? "").slice(0, 200);
  const day = (value?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value! : null);
  const since = day(query.since);
  const until = day(query.until);
  const page = Math.min(Math.max(Number.parseInt(query.page ?? "1", 10) || 1, 1), MAX_PAGE);
  const [counts, { notes, more }] = await Promise.all([libraryCounts(), searchContentLibrary({ query: q, kind, ticker, since, until, limit: PAGE, offset: (page - 1) * PAGE })]);
  const href = (next: { kind?: string | null; page?: number }) => {
    const params = new URLSearchParams();
    const k = next.kind === undefined ? kind : next.kind;
    if (k) params.set("kind", k);
    if (q) params.set("q", q);
    if (ticker) params.set("ticker", ticker);
    if (since) params.set("since", since);
    if (until) params.set("until", until);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const text = params.toString();
    return text ? `/brain/content?${text}` : "/brain/content";
  };
  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight">Aggregator content</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        The Content Library holds what Content Aggregator feeds learn: a short note per article, writing-style samples from sources with Learn voice on, daily summaries and chart descriptions. It is kept apart from the Master Brain and is not
        attributed to any organization, brand or person. It is stored for future content-generation tools.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={href({ kind: null })} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${!kind ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line bg-white"}`}>
          All {Object.values(counts).reduce((a, b) => a + b, 0)}
        </Link>
        {KINDS.map((k) => (
          <Link key={k.id} href={href({ kind: k.id })} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${kind === k.id ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line bg-white"}`}>
            {k.label} {counts[k.id]}
          </Link>
        ))}
      </div>
      <form action="/brain/content" className="mt-3 flex flex-wrap gap-2">
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        <input name="q" defaultValue={q} placeholder="Search words, a topic or a site" aria-label="Search the Content Library" className="pc-control min-w-48 flex-1 text-sm" />
        <input name="ticker" defaultValue={ticker ?? ""} placeholder="Ticker" aria-label="Ticker" className="pc-control w-28 text-sm" />
        <label className="flex items-center gap-1 text-xs text-muted">
          Saved from
          <input type="date" name="since" defaultValue={since ?? ""} className="pc-control text-sm" />
        </label>
        <label className="flex items-center gap-1 text-xs text-muted">
          to
          <input type="date" name="until" defaultValue={until ?? ""} className="pc-control text-sm" />
        </label>
        <Button type="submit" variant="secondary">
          Search
        </Button>
        {q || kind || ticker || since || until ? (
          <Link href="/brain/content" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">
            Clear
          </Link>
        ) : null}
      </form>
      {notes.length ? (
        <ul className="mt-4 space-y-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{KINDS.find((k) => k.id === note.kind)?.label ?? note.kind}</Badge>
                <p className="pc-break min-w-0 flex-1 font-semibold">{note.title}</p>
                <span className="text-xs text-muted">{note.updatedAt.toISOString().slice(0, 10)}</span>
              </div>
              <p className="pc-break mt-2 line-clamp-4 whitespace-pre-line text-sm">{note.body}</p>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted">
                {note.sourceKey ? <span>{note.sourceKey}</span> : null}
                {note.tickers.slice(0, 6).map((t) => (
                  <Badge key={t} tone="accent">
                    ${t}
                  </Badge>
                ))}
                {note.sourceUrl ? (
                  <a href={note.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    Original ↗
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {page > 1 || more ? (
        <div className="mt-4 flex gap-3 text-sm">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className="font-semibold text-accent hover:underline">
              ← Previous
            </Link>
          ) : null}
          <span className="text-muted">Page {page}</span>
          {more && page < MAX_PAGE ? (
            <Link href={href({ page: page + 1 })} className="font-semibold text-accent hover:underline">
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
      {notes.length ? null : (
        <p className="mt-4 rounded-xl border border-line bg-white p-6 text-sm text-muted">{q || kind || ticker || since || until ? "Nothing matches." : "Empty so far. It fills as Content Aggregator feeds collect articles."}</p>
      )}
    </div>
  );
}
