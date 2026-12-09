import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { ChartEditor } from "@/features/charts/editor";
import { loadSeries, marketStatus, todayIso } from "@/features/charts/market";
import { chartTemplateStaff } from "@/features/charts/platform-auth";
import { createPlatformTemplateAction, platformFetchSeriesAction, platformSearchTickersAction, updatePlatformTemplateAction } from "@/features/charts/platform-actions";
import { listPlatformTemplates } from "@/features/charts/platform-templates";
import { SAMPLE_CSV } from "@/features/charts/sample";
import { applyStyle } from "../../../../../../../../modules/charts/spec";
import { defaultSpec } from "../../../../../../../../modules/charts/templates";

export const metadata = { title: "Edit ChartBuilder template" };

const noProject = async () => ({ ok: false as const, error: "Charts are not saved in the console." });

/** The ChartBuilder editor on an app-wide template (or a new one at /chart-templates/new). */
export default async function EditPlatformTemplatePage({ params }: { params: Promise<{ templateId: string }> }) {
  if (!(await chartTemplateStaff())) return <Denied title="You need permission to manage apps to edit ChartBuilder templates." />;
  const { templateId } = await params;
  const templates = await listPlatformTemplates();
  const isNew = templateId === "new";
  const editing = isNew ? null : templates.find((t) => t.id === templateId);
  if (!isNew && !editing) return <Denied title="That template no longer exists." />;
  const base = editing ?? templates[0];
  let spec = defaultSpec(todayIso(), base?.style, base?.id ?? null);
  if (base) spec = applyStyle(spec, base.style, base.id);
  if (base) spec.size = { preset: "custom", w: base.style.design.w, h: base.style.design.h };
  const status = marketStatus();
  if (!status.massive && !status.tiingo) spec.data = { ...spec.data, symbol: "CSV", csv: SAMPLE_CSV, period: "MAX" };
  const loaded = await loadSeries(spec.data);
  return (
    <div className="space-y-4">
      <PageHeader
        title={editing ? `Edit ${editing.name}` : "New ChartBuilder template"}
        description={editing ? "Every organization's copy of this template changes when you save." : "Start from the look below, change it, then save it under a new name. Every organization gets it."}
        actions={
          <Link href="/chart-templates" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">
            All templates
          </Link>
        }
      />
      <ChartEditor
        key={editing?.id ?? "new"}
        consoleMode={{ backHref: "/chart-templates" }}
        editingTemplate={editing ? { id: editing.id, name: editing.name, description: editing.description, category: editing.category } : { id: "", name: "", description: "", category: base?.category ?? "PROMO" }}
        initialSpec={spec}
        initialSeries={loaded.ok ? loaded.series : null}
        initialError={loaded.ok ? null : loaded.error}
        chartId={null}
        chartName=""
        projectId={null}
        templates={templates.map((t) => ({ id: t.id, name: t.name, category: t.category, style: t.style, locked: true, kind: "app" }))}
        projects={[]}
        marketNote={null}
        actions={{
          fetchSeries: platformFetchSeriesAction,
          save: noProject,
          createProject: noProject,
          saveTemplate: createPlatformTemplateAction,
          updateTemplate: updatePlatformTemplateAction,
          searchTickers: platformSearchTickersAction,
        }}
      />
    </div>
  );
}
