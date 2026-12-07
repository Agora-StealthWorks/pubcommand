import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteTemplateForm, resetStarterTemplateForm, restoreTemplateForm } from "@/features/charts/actions";
import { canEditTemplate, chartsAccess } from "@/features/charts/context";
import { listDeletedTemplates, listTemplates } from "@/features/charts/server";
import { getOrgContext } from "@/lib/org";
import { renderChartSvg } from "../../../../../../../../../modules/charts/render";
import { normalizeSpec } from "../../../../../../../../../modules/charts/spec";

function demoBars() {
  const bars = [];
  let value = 40;
  for (let i = 0; i < 120; i += 1) {
    value *= 1 + 0.004 + 0.02 * Math.sin(i / 6) * 0.5;
    bars.push({ t: Date.UTC(2024, 0, 1) + i * 3 * 86_400_000, o: value, h: value, l: value, c: value });
  }
  return bars;
}

export default async function ChartTemplatesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  const access = await chartsAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  const [templates, deletedRows] = await Promise.all([listTemplates(access.scope.organizationId), listDeletedTemplates(access.scope.organizationId)]);
  const deleted = deletedRows.filter((row) => (row.locked ? access.canManage : row.createdById === access.scope.actorId || access.canManage));
  const bars = demoBars();
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-2xl text-sm text-muted">
        Templates are shared by the whole team. Make one from the editor with “Save as template”, or change one with the pencil. Starters are locked: only ChartBuilder admins
        (charts.write) can edit or delete them. Previews use example data.
      </p>
      {(
        [
          ["PROMO", "Promo"],
          ["PUBLICATION", "Publication"],
        ] as const
      ).map(([category, heading]) => {
        const group = templates.filter((template) => (category === "PROMO" ? template.category !== "PUBLICATION" : template.category === "PUBLICATION"));
        if (!group.length) return null;
        return (
          <section key={category} className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
              {heading} <span className="font-normal normal-case tracking-normal">({group.length})</span>
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.map((template) => {
                const index = templates.indexOf(template);
                const spec = normalizeSpec(
                  { ...template.style, size: { preset: "custom", w: template.style.design.w, h: template.style.design.h }, title: "Example ({ticker})", data: { symbol: "EXMPL" } },
                  "2026-01-01",
                );
                const svg = renderChartSvg({ spec, bars, meta: { ticker: "EXMPL", name: "Example", source: "example data", unit: "$" }, idPrefix: `t${index}`, imageHref: (id) => `/charts/assets/${id}` }).replace(
                  /width="\d+" height="\d+"/,
                  'width="100%"',
                );
                const removable = template.locked ? access.canManage : template.createdById === access.scope.actorId || access.canManage;
                const editable = canEditTemplate(template, access);
                return (
                  <li key={template.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-white">
                    <div className="[&_svg]:block [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
                    <div className="p-3">
                      <p className="font-semibold">
                        {template.name} {template.locked ? <span className="ml-1 rounded bg-canvas px-1.5 py-0.5 text-xs text-muted">Starter</span> : null}
                      </p>
                      <p className="text-sm text-muted">{template.description || (template.category === "PROMO" ? "Promo" : "Publication")}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <Link href={`/charts?template=${template.id}`} className="inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white">
                          Use
                        </Link>
                        {editable ? (
                          <Link
                            href={`/charts?editTemplate=${template.id}`}
                            aria-label={`Edit ${template.name}`}
                            title="Edit template"
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink hover:bg-canvas"
                          >
                            <svg
                              aria-hidden
                              viewBox="0 0 20 20"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-4 w-4"
                            >
                              <path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5z" />
                              <path d="M11.5 5.5l3 3" />
                            </svg>
                            Edit
                          </Link>
                        ) : null}
                        {template.locked && template.slug && access.canManage ? (
                          <form action={resetStarterTemplateForm}>
                            <input type="hidden" name="templateId" value={template.id} />
                            <Button type="submit" variant="ghost" size="sm" title="Put this starter back to its original design">
                              Reset
                            </Button>
                          </form>
                        ) : null}
                        {removable ? (
                          <form action={deleteTemplateForm} className="ml-auto">
                            <input type="hidden" name="templateId" value={template.id} />
                            <Button type="submit" variant="ghost" size="sm" className="text-[#b42318]">
                              Delete
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {deleted.length ? (
        <details className="rounded-xl border border-line bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-muted">Deleted templates ({deleted.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {deleted.map((row) => (
              <li key={row.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="font-semibold">{row.name}</span>
                {row.locked ? <span className="rounded bg-canvas px-1.5 py-0.5 text-xs text-muted">Starter</span> : null}
                <span className="text-muted">deleted {row.deletedAt.toISOString().slice(0, 10)}</span>
                <form action={restoreTemplateForm} className="ml-auto">
                  <input type="hidden" name="templateId" value={row.id} />
                  <Button type="submit" variant="secondary" size="sm">
                    Restore
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
