import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { funnelLabel } from "@/features/publications/records";
import { pubSizeReport, type Growth, type PubSizeRow } from "./pub-sizes";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
const SORTS = ["name", "code", "type", "brand", "size", "d1", "d7", "d30", "d365"] as const;
type Sort = (typeof SORTS)[number];

function GrowthCell({ g }: { g: Growth }) {
  if (!g) return <span className="text-muted">—</span>;
  const tone = g.change > 0 ? "text-[#067647]" : g.change < 0 ? "text-[#912018]" : "text-muted";
  const sign = g.change > 0 ? "+" : "";
  return (
    <span className={tone}>
      {sign}
      {g.change.toLocaleString("en-US")}
      {g.pct != null ? <span className="ml-1 text-xs">({sign}{g.pct}%)</span> : null}
    </span>
  );
}

const nameOf = (r: PubSizeRow) => r.publication?.name ?? r.sheet.name;
const value = (r: PubSizeRow, s: Sort): string | number => {
  switch (s) {
    case "name": return nameOf(r).toLowerCase();
    case "code": return r.code;
    case "type": return funnelLabel(r.publication?.funnel ?? null);
    case "brand": return (r.publication?.brand ?? "").toLowerCase();
    case "size": return r.size;
    default: return r.growth[s]?.change ?? -Infinity;
  }
};

/**
 * The Pub Size table: every pub code's list size and growth. The console (`orgId` null) sees every code, with links
 * to the registry and the "Not in the registry" list. The Reporting app has an Org only / All toggle (`?scope=all`):
 * Org only (the default) shows the organization's own publications, All shows every code.
 */
export async function PubSizeReport({ query, orgId, basePath }: { query: { sort?: string; dir?: string; scope?: string }; orgId: string | null; basePath: string }) {
  const console = orgId === null;
  const all = console || query.scope === "all";
  const sort: Sort = (SORTS as readonly string[]).includes(query.sort ?? "") ? (query.sort as Sort) : "size";
  const dir = query.dir === "asc" ? 1 : query.dir === "desc" ? -1 : sort === "name" || sort === "code" || sort === "type" || sort === "brand" ? 1 : -1;
  const { date, rows } = await pubSizeReport({ orgId: all ? null : orgId });
  const sorted = [...rows].sort((a, b) => {
    const x = value(a, sort);
    const y = value(b, sort);
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
  const missing = rows.filter((r) => !r.publication).length;
  const total = rows.reduce((n, r) => n + r.size, 0);
  const head = (key: Sort, label: string, right?: boolean) => {
    const active = sort === key;
    const next = active && dir === -1 ? "asc" : active ? "desc" : key === "name" || key === "code" || key === "type" || key === "brand" ? "asc" : "desc";
    return (
      <th className={`${th} ${right ? "text-right" : ""}`} aria-sort={active ? (dir === 1 ? "ascending" : "descending") : undefined}>
        <Link href={`${basePath}?sort=${key}&dir=${next}${all && !console ? "&scope=all" : ""}`} className={`inline-flex min-h-8 items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}>
          {label} <span aria-hidden>{active ? (dir === 1 ? "▲" : "▼") : "↕"}</span>
        </Link>
      </th>
    );
  };
  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {date ? (
            <>
              List sizes (active unique customers) on {new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} · {rows.length} publications · {total.toLocaleString("en-US")} in all. {console ? "Names, type and brand come from the Publications registry." : null}
            </>
          ) : (
            console ? "No list sizes saved yet. Paste the daily list size sheet on Reporting → Sources." : all ? "No list sizes saved yet." : "No list sizes for your organization's publications yet. Switch to All to see every publication."
          )}
        </p>
        {!console ? (
          <nav className="flex rounded-lg border border-line bg-white p-0.5 text-sm" aria-label="Which publications">
            {(
              [
                ["Org only", false],
                ["All", true],
              ] as const
            ).map(([label, isAll]) => (
              <Link
                key={label}
                href={`${basePath}?sort=${sort}&dir=${dir === 1 ? "asc" : "desc"}${isAll ? "&scope=all" : ""}`}
                aria-current={all === isAll ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-md px-3 font-semibold ${all === isAll ? "bg-accent text-white" : "text-ink hover:bg-canvas"}`}
              >
                {label}
              </Link>
            ))}
          </nav>
        ) : null}
        {console ? (
          <Link href="/reporting/publications/missing" className={`inline-flex min-h-10 items-center rounded-lg border px-3 text-sm font-semibold ${missing ? "border-[#fedf89] bg-[#fffaeb] text-[#93370d]" : "border-line bg-white"}`}>
            Not in the registry ({missing})
          </Link>
        ) : null}
      </div>
      <div className="rounded-xl border border-line bg-white">
        <TableScroll>
          <table className="w-full min-w-[60rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {head("name", "Publication")}
                {head("code", "Pub code")}
                {head("type", "Type")}
                {head("brand", "Brand")}
                {head("size", "List size", true)}
                {head("d1", "1 day", true)}
                {head("d7", "7 days", true)}
                {head("d30", "30 days", true)}
                {head("d365", "1 year", true)}
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-10 text-center text-muted">No list sizes yet.</td>
                </tr>
              ) : null}
              {sorted.map((r) => (
                <tr key={r.code} className="border-b border-line last:border-0">
                  <td className="px-3 py-2">
                    {r.publication && console ? (
                      <Link href={`/publications/publications/${r.publication.id}`} className="font-medium text-accent hover:underline">{r.publication.name}</Link>
                    ) : r.publication ? (
                      <span className="font-medium">{r.publication.name}</span>
                    ) : (
                      <span>
                        {r.sheet.name || r.code} <Link href="/reporting/publications/missing" className="ml-1 text-xs font-semibold text-[#93370d]">not in registry</Link>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-semibold">{r.code}</td>
                  <td className="px-3 py-2">{r.publication ? funnelLabel(r.publication.funnel) : <span className="text-muted">{r.sheet.type || "—"}</span>}</td>
                  <td className="px-3 py-2">{r.publication?.brand ?? <span className="text-muted">—</span>}</td>
                  <td className={`${num} font-semibold`}>{r.size.toLocaleString("en-US")}</td>
                  <td className={num}><GrowthCell g={r.growth.d1} /></td>
                  <td className={num}><GrowthCell g={r.growth.d7} /></td>
                  <td className={num}><GrowthCell g={r.growth.d30} /></td>
                  <td className={num}><GrowthCell g={r.growth.d365} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
      <p className="mt-3 text-xs text-muted">Growth compares today&apos;s size with the latest size saved on or before that many days ago; &quot;—&quot; until that day has been saved. A new day is saved each morning once the daily list size sheet has been refreshed.</p>
    </div>
  );
}
