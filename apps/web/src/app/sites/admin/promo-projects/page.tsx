import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { Denied, PageHeader } from "@/components/ui";
import { consoleProjectStaff, listAllProjects } from "@/features/promo-projects/console";
import { fmtDayFull } from "../../../../../../../modules/editorial/dates";

export const metadata = { title: "Promo projects" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Promos → Promo projects: every organization's promo projects, read-only (platform admins). */
export default async function ConsolePromoProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string; org?: string }> }) {
  const staff = await consoleProjectStaff();
  if (!staff) return <Denied title="Promo projects are for platform admins." />;
  const query = await searchParams;
  const org = query.org && UUID.test(query.org) ? query.org : undefined;
  const { rows, orgs } = await listAllProjects({ q: query.q?.slice(0, 200), org });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Promo projects"
        description="Every organization's promo projects, from idea to launch. Read-only: organizations change their projects in Calendar → Promo projects."
        actions={
          staff.superAdmin ? (
            <Link href="/promo-projects/ideas" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">
              Big Ideas
            </Link>
          ) : null
        }
      />
      <form action="/promo-projects" className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-3">
        <Input name="q" defaultValue={query.q ?? ""} placeholder="Search promo titles" aria-label="Search" className="w-full sm:w-72" />
        <select name="org" defaultValue={org ?? ""} aria-label="Organization" className="pc-control min-h-11">
          <option value="">Every organization</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        <span className="ml-auto text-sm text-muted">
          {rows.length} project{rows.length === 1 ? "" : "s"}
          {rows.length === 500 ? " (the 500 changed most recently)" : ""}
        </span>
      </form>
      <TableScroll>
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Promo</th>
              <th className="px-3 py-2">Organization · brand</th>
              <th className="px-3 py-2">Stage</th>
              <th className="px-3 py-2">Launch date</th>
              <th className="whitespace-nowrap px-3 py-2">Copy platforms</th>
              <th className="whitespace-nowrap px-3 py-2">Drafts</th>
              <th className="px-3 py-2">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2.5 font-medium">
                  {r.title}
                  {r.lifecycle === "draft" ? <span className="ml-1.5 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">Draft promo</span> : null}
                </td>
                <td className="px-3 py-2.5">
                  {r.organization} · <span className="text-muted">{r.brand}</span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: `${r.stageColor}1f`, color: r.stageColor }}>
                    {r.stage}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {r.date ? fmtDayFull(r.date) : "—"}
                  {r.date && r.estimated ? <span className="ml-1.5 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
                </td>
                <td className="px-3 py-2.5 tabular-nums">{r.platforms}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.drafts}</td>
                <td className="px-3 py-2.5 text-right">
                  <Link href={`/promo-projects/${r.id}`} className="inline-flex min-h-9 items-center whitespace-nowrap rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                    Open
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  No promo projects match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}
