import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { createProjectAction, fetchSeriesAction, listImagesAction, saveChartAction, saveTemplateAction, searchTickersAction, updateTemplateAction, uploadImageAction } from "@/features/charts/actions";
import { canEditTemplate, chartsAccess } from "@/features/charts/context";
import { listProjects } from "@/features/charts/data";
import { ChartEditor } from "@/features/charts/editor";
import { loadSeries, marketStatus, todayIso } from "@/features/charts/market";
import { SAMPLE_CSV } from "@/features/charts/sample";
import { listTemplates, loadChart } from "@/features/charts/server";
import { getOrgContext } from "@/lib/org";
import { applyStyle } from "../../../../../../../../modules/charts/spec";
import { defaultSpec } from "../../../../../../../../modules/charts/templates";

export default async function ChartsEditorPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ chart?: string; template?: string; editTemplate?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  const access = await chartsAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { organizationId, brandId } = access.scope;
  const [templates, projects] = await Promise.all([listTemplates(organizationId), listProjects(organizationId, brandId)]);
  const status = marketStatus();
  const connected = status.massive || status.tiingo;

  // ?editTemplate=<id>: the editor in template mode, saving the look back over that template.
  const editing = query.editTemplate ? (templates.find((item) => item.id === query.editTemplate) ?? null) : null;
  if (editing && editing.kind === "app") return <Denied title="This is an app-wide template: it is changed in the platform console. Open it with Use and choose “Save as template” to keep your own version." />;
  if (editing && !canEditTemplate(editing, access)) return <Denied title="Only a ChartBuilder admin (charts.write) can edit a predefined template." />;
  const stored = !editing && query.chart ? await loadChart(organizationId, brandId, query.chart) : null;
  let spec;
  if (stored) {
    spec = stored.spec;
  } else {
    const template = editing ?? templates.find((item) => item.id === query.template) ?? templates[0];
    spec = defaultSpec(todayIso(), template?.style, template?.id ?? null);
    if (template) spec = applyStyle(spec, template.style, template.id);
    // A template is edited at the size it was designed at.
    if (editing) spec.size = { preset: "custom", w: editing.style.design.w, h: editing.style.design.h };
    if (!connected) spec.data = { ...spec.data, symbol: "CSV", csv: SAMPLE_CSV, period: "MAX" };
  }
  // Reopened charts show the exact bars that were saved; new charts load fresh data.
  const loaded = stored
    ? { ok: true as const, series: { symbol: stored.symbol, name: stored.seriesName, source: stored.source, unit: (stored.unit === "" ? "" : "$") as "" | "$", warnings: stored.warningsList, bars: stored.barsList, compare: stored.compareList } }
    : await loadSeries(spec.data);

  return (
    <ChartEditor
      key={editing ? `template-${editing.id}` : (stored?.id ?? "new")}
      editingTemplate={editing ? { id: editing.id, name: editing.name, description: editing.description, category: editing.category } : null}
      initialSpec={spec}
      initialSeries={loaded.ok ? loaded.series : null}
      initialError={loaded.ok ? null : loaded.error}
      chartId={stored?.id ?? null}
      chartName={stored?.name ?? ""}
      projectId={stored?.projectId ?? null}
      templates={templates.map((t) => ({ id: t.id, name: t.name, category: t.category, style: t.style, locked: t.locked, kind: t.kind, mine: Boolean(t.createdById) && t.createdById === access.scope.actorId }))}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      marketNote={
        connected
          ? null
          : "Market data is not connected yet: MASSIVE_API_KEY and TIINGO_API_KEY are not set, so tickers cannot load. FRED series (FRED:DGS10) and pasted CSV work now. The chart below uses example CSV data."
      }
      actions={{ fetchSeries: fetchSeriesAction, save: saveChartAction, createProject: createProjectAction, saveTemplate: saveTemplateAction, updateTemplate: updateTemplateAction, uploadImage: uploadImageAction, listImages: listImagesAction, searchTickers: searchTickersAction }}
    />
  );
}
