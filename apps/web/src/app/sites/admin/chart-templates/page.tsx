import Link from "next/link";
import { Button } from "@pubcommand/ui";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { chartTemplateStaff } from "@/features/charts/platform-auth";
import { deletePlatformTemplateForm, movePlatformTemplateForm, restorePlatformTemplateForm } from "@/features/charts/platform-actions";
import { listPlatformTemplates } from "@/features/charts/platform-templates";
import { demoBars, templatePreviewSvg } from "@/features/charts/template-preview";

export const metadata = { title: "ChartBuilder templates" };

/**
 * Console → Admin Settings → ChartBuilder templates: the predefined templates every organization gets.
 * Edit opens the ChartBuilder editor on the template; a save reaches every organization at once.
 * Templates made for one organization, and each organization's own, are managed in that organization.
 */
export default async function ChartTemplatesConsolePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  if (!(await chartTemplateStaff())) return <Denied title="You need permission to manage apps to edit ChartBuilder templates." />;
  const query = await searchParams;
  const all = await listPlatformTemplates({ includeDeleted: true });
  const live = all.filter((t) => !t.deletedAt);
  const removed = all.filter((t) => t.deletedAt);
  const bars = demoBars();
  return (
    <div className="space-y-5">
      <PageHeader
        title="ChartBuilder templates"
        description="The predefined templates every organization gets in ChartBuilder, in this order. A saved change reaches every organization at once; a new or restored template shows up in each organization within a few minutes. Organizations can hide one for themselves and add their own predefined templates in ChartBuilder → Templates."
        actions={
          <Link href="/chart-templates/new" className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white">
            New template
          </Link>
        }
      />
      <Flash error={query.error} notice={query.notice} />
      {(
        [
          ["PROMO", "Promo"],
          ["PUBLICATION", "Publication"],
        ] as const
      ).map(([category, heading]) => {
        const group = live.filter((t) => (category === "PUBLICATION" ? t.category === "PUBLICATION" : t.category !== "PUBLICATION"));
        if (!group.length) return null;
        return (
          <section key={category} className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
              {heading} <span className="font-normal normal-case tracking-normal">({group.length})</span>
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.map((template, i) => (
                <li key={template.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-white">
                  <div className="[&_svg]:block [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: templatePreviewSvg(template.style, live.indexOf(template), bars) }} />
                  <div className="p-3">
                    <p className="font-semibold">{template.name}</p>
                    <p className="text-sm text-muted">{template.description || heading}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Link href={`/chart-templates/${template.id}`} className="inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white">
                        Edit
                      </Link>
                      <form action={movePlatformTemplateForm}>
                        <input type="hidden" name="templateId" value={template.id} />
                        <input type="hidden" name="direction" value="up" />
                        <Button type="submit" variant="ghost" size="sm" disabled={i === 0} aria-label={`Move ${template.name} earlier`} title="Move earlier">
                          ↑
                        </Button>
                      </form>
                      <form action={movePlatformTemplateForm}>
                        <input type="hidden" name="templateId" value={template.id} />
                        <input type="hidden" name="direction" value="down" />
                        <Button type="submit" variant="ghost" size="sm" disabled={i === group.length - 1} aria-label={`Move ${template.name} later`} title="Move later">
                          ↓
                        </Button>
                      </form>
                      <form action={deletePlatformTemplateForm} className="ml-auto">
                        <input type="hidden" name="templateId" value={template.id} />
                        <Button type="submit" variant="ghost" size="sm" className="text-[#b42318]">
                          Remove
                        </Button>
                      </form>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {removed.length ? (
        <details className="rounded-xl border border-line bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-muted">Removed templates ({removed.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {removed.map((row) => (
              <li key={row.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="font-semibold">{row.name}</span>
                <span className="text-muted">removed {row.deletedAt?.toISOString().slice(0, 10)}</span>
                <form action={restorePlatformTemplateForm} className="ml-auto">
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
