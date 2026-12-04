import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { listPublications } from "@/features/calendar/data";
import { BrandScopeSwitch } from "@/features/calendar/scope-switch";
import { calendarBrands, itemHref } from "@/features/calendar/scope";
import { LinkButton, PubChip } from "@/features/calendar/ui";
import { listProjects, type ProjectListRow } from "@/features/promo-projects/data";
import { loadPublicationTypes } from "@/features/publication-types/store";
import { fmtDayFull } from "../../../../../../../../../modules/editorial/dates";
import { boardSections, filterRows, parseSort, projectDate, type BoardSection, type BoardSort } from "../../../../../../../../../modules/editorial/projects";

type Query = { q?: string; pub?: string; upcoming?: string; f?: string; sort?: string; dir?: string; error?: string; notice?: string };

// Fixed widths (the Promo column takes the rest) so the columns line up across the sections.
const COLUMNS: { key: BoardSort["by"]; label: string; width?: string }[] = [
  { key: "pub", label: "Pub", width: "w-24" },
  { key: "stage", label: "Stage", width: "w-32" },
  { key: "date", label: "Launch date", width: "w-36" },
  { key: "promo", label: "Promo" },
  { key: "copywriter", label: "Copywriter", width: "w-36" },
  { key: "guru", label: "Guru", width: "w-36" },
];

/**
 * Calendar → Promo projects: every promo from idea to launch, grouped by its publication's type in the registry,
 * then the Idea backlog. Search, publication filter, "Upcoming only" (on by default), sortable columns.
 */
export default async function PromoProjectsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const scope = await calendarBrands(ctx);
  const [rows, types, publications] = await Promise.all([
    listProjects(ctx.resolved.id, scope.brands),
    loadPublicationTypes(),
    listPublications(ctx.resolved.id, scope.brandIds, true),
  ]);
  // The checkbox only posts when ticked, so a submitted form (f=1) without it means "everything".
  const upcomingOnly = query.f === "1" ? query.upcoming === "1" : query.upcoming !== "0";
  const sort = parseSort(query.sort, query.dir);
  const filtered = filterRows(rows, query.q, query.pub || undefined);
  const { pipeline, backlog } = boardSections(filtered, types.filter((t) => !t.archivedAt || rows.some((r) => r.typeKey === t.key)), { upcomingOnly, sort });
  const pubColor = new Map(publications.map((p) => [p.code, p.color]));
  const pubOptions = [...new Set(rows.map((r) => r.pubCode ?? r.pubName).filter((v): v is string => Boolean(v)))].sort();
  const sortHref = (by: BoardSort["by"]) => {
    const p = new URLSearchParams();
    if (query.q) p.set("q", query.q);
    if (query.pub) p.set("pub", query.pub);
    if (!upcomingOnly) p.set("upcoming", "0");
    p.set("sort", by);
    p.set("dir", sort.by === by && sort.dir === "asc" ? "desc" : "asc");
    return `/editorial/promos?${p.toString()}`;
  };
  const total = pipeline.reduce((n, s) => n + s.rows.length, 0) + backlog.reduce((n, s) => n + s.rows.length, 0);

  const table = (section: BoardSection<ProjectListRow>) => (
    <section key={section.key} className="overflow-hidden rounded-xl border border-line bg-white" aria-labelledby={`sec-${section.key}`}>
      <h3 id={`sec-${section.key}`} className="flex items-center gap-2 px-4 py-3 font-semibold">
        {section.label} <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{section.rows.length}</span>
      </h3>
      {/* Phones: one small card per project. */}
      <ul className="divide-y divide-line border-t border-line sm:hidden">
        {section.rows.map((r) => (
          <ProjectCard key={r.id} row={r} color={r.pubCode ? pubColor.get(r.pubCode) : undefined} href={itemHref("project", r.id, r.brandId, ctx.brand.id)} brand={scope.all ? scope.nameOf(r.brandId) : null} />
        ))}
      </ul>
      {/* relative: keeps the screen-reader-only "Open" header inside the scroll box. */}
      <div className="relative hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[960px] table-fixed text-sm">
          <thead className="border-y border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className={`${c.width ?? ""} px-3 py-2 font-semibold`} aria-sort={sort.by === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <Link href={sortHref(c.key)} className={sort.by === c.key ? "text-accent" : "hover:text-ink"}>
                    {c.label} {sort.by === c.key ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
                  </Link>
                </th>
              ))}
              <th className="w-32 px-3 py-2">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <ProjectRow key={r.id} row={r} color={r.pubCode ? pubColor.get(r.pubCode) : undefined} href={itemHref("project", r.id, r.brandId, ctx.brand.id)} brand={scope.all ? scope.nameOf(r.brandId) : null} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Promo projects</h2>
          <p className="text-sm text-muted">Every promo from idea to launch, grouped by publication type. Click a column to sort.</p>
        </div>
        {ctx.canWrite ? (
          <LinkButton href="/editorial/promos/new" primary>
            + Promo project
          </LinkButton>
        ) : null}
      </div>

      <form action="/editorial/promos" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3">
        <input type="hidden" name="f" value="1" />
        {query.sort ? <input type="hidden" name="sort" value={sort.by} /> : null}
        {query.dir ? <input type="hidden" name="dir" value={sort.dir} /> : null}
        {scope.canAll ? <BrandScopeSwitch all={scope.all} brandName={ctx.brand.name} /> : null}
        <Input name="q" defaultValue={query.q ?? ""} placeholder="Search promos, copywriters, gurus" aria-label="Search" className="w-full sm:w-72" />
        <select name="pub" defaultValue={query.pub ?? ""} aria-label="Publication" className="pc-control">
          <option value="">Publication: all</option>
          {pubOptions.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="upcoming" value="1" defaultChecked={upcomingOnly} /> Upcoming only
        </label>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        <span className="ml-auto text-sm text-muted">
          {total} project{total === 1 ? "" : "s"}
        </span>
      </form>

      {pipeline.map(table)}
      {pipeline.length === 0 ? (
        <p className="rounded-xl border border-line bg-white px-4 py-8 text-center text-sm text-muted">
          {rows.length ? "Nothing matches these filters." : "No promo projects yet. Send a copy platform from Copy tools, or add one with + Promo project."}
        </p>
      ) : null}

      {backlog.length ? (
        <>
          <div className="flex items-center gap-3 pt-2 text-xs font-semibold uppercase tracking-wide text-accent" role="separator">
            <span className="h-px flex-1 border-t border-dashed border-accent/40" />
            💡 Idea backlog
            <span className="h-px flex-1 border-t border-dashed border-accent/40" />
          </div>
          {backlog.map(table)}
        </>
      ) : null}

      <p className="text-xs text-muted">
        <span className="rounded bg-[#fef0c7] px-1 font-semibold text-[#93370d]">est.</span> = estimated launch date, not final yet. Stages are set in Settings → Calendar.
      </p>
    </div>
  );
}

function StagePill({ stage }: { stage: ProjectListRow["stage"] }) {
  return (
    <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: `${stage.color}1f`, color: stage.color }}>
      {stage.name}
    </span>
  );
}

function ProjectCard({ row, color, href, brand }: { row: ProjectListRow; color?: string; href: string; brand: string | null }) {
  const date = projectDate(row);
  return (
    <li>
      <Link prefetch={false} href={href} className="block px-4 py-3 hover:bg-canvas">
        <span className="block break-words font-medium [overflow-wrap:anywhere]">{row.title}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <StagePill stage={row.stage} />
          <span className="tabular-nums">
            {date.day ? fmtDayFull(date.day) : "No date"}
            {date.day && date.estimated ? <span className="ml-1 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
          </span>
          {row.pubCode ? <PubChip code={row.pubCode} color={color} /> : row.pubName ? <span>{row.pubName}</span> : null}
          {brand ? <span className="rounded-full bg-canvas px-2 py-0.5 font-medium">{brand}</span> : null}
        </span>
      </Link>
    </li>
  );
}

function ProjectRow({ row, color, href, brand }: { row: ProjectListRow; color?: string; href: string; brand: string | null }) {
  const date = projectDate(row);
  return (
    <tr className="border-b border-line last:border-0">
      <td className="whitespace-nowrap px-3 py-2.5">{row.pubCode ? <PubChip code={row.pubCode} color={color} /> : <span className="text-muted">{row.pubName ?? "—"}</span>}</td>
      <td className="px-3 py-2.5">
        <StagePill stage={row.stage} />
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
        {date.day ? fmtDayFull(date.day) : "—"}
        {date.day && date.estimated ? <span className="ml-1.5 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
      </td>
      <td className="break-words px-3 py-2.5 font-medium [overflow-wrap:anywhere]">
        {row.title}
        {brand ? <span className="ml-1.5 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{brand}</span> : null}
      </td>
      <td className="px-3 py-2.5">{row.copywriters.join(", ") || "—"}</td>
      <td className="px-3 py-2.5">{row.gurus.join(", ") || "—"}</td>
      <td className="px-3 py-2.5 text-right">
        <Link prefetch={false} href={href} className="inline-flex min-h-9 items-center whitespace-nowrap rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          See more
        </Link>
      </td>
    </tr>
  );
}
