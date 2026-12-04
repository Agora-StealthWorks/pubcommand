import { rawPrisma, withOrgContext } from "@pubcommand/db";
import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { loadPlatformTemplate } from "@/features/copy-tools/send";
import { loadStageRows } from "@/features/promo-projects/data";
import { defaultStagesAction, ownStagesAction, resetCopyEmailAction, saveCopyEmailAction, saveStagesAction } from "@/features/promo-projects/settings-actions";
import { calendarSettingsContext, settingsBrand } from "@/features/promo-projects/settings-context";
import { PLATFORM_MERGE_FIELDS } from "../../../../../../../../../modules/copy-tools/platform";
import { effectiveStages, mapStagesByName } from "../../../../../../../../../modules/editorial/projects";
import { PROMO_DRAFTS_ENABLED } from "../../../../../../../../../modules/editorial/features";

export const metadata = { title: "Calendar settings" };

type Query = { brand?: string; error?: string; notice?: string; mapping?: string };

const box = "rounded-xl border border-line bg-white";
const check = "h-4 w-4";

/**
 * Settings → Calendar: promo project stages and the copy platform email, for the organization default or one brand
 * (a brand without its own uses the default). Publishing schedules live on each publication's Publication Setup record.
 */
export default async function CalendarSettingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const query = await searchParams;
  const viewer = await calendarSettingsContext(slug);
  if (!viewer) return <Denied title="Only an admin can change Calendar settings" />;
  const target = settingsBrand(viewer, query.brand);
  const [stageRows, template, projectCounts] = await Promise.all([
    loadStageRows(viewer.organizationId),
    viewer.canEmail ? loadPlatformTemplate(viewer.organizationId, target.brandId) : null,
    withOrgContext(rawPrisma(), viewer.organizationId, (tx) => tx.promoProject.groupBy({ by: ["stageId"], where: { organizationId: viewer.organizationId, deletedAt: null }, _count: { _all: true } })),
  ]);
  const inUse = new Map(projectCounts.map((c) => [c.stageId, c._count._all]));
  const ownStages = target.brandId ? stageRows.filter((s) => s.brandId === target.brandId) : [];
  const hasOwnStages = ownStages.length > 0;
  const defaults = effectiveStages(stageRows, null);
  const list = target.brandId ? (hasOwnStages ? effectiveStages(stageRows, target.brandId) : defaults) : defaults;
  const editable = !target.brandId || hasOwnStages;
  const unmatched = hasOwnStages ? [...mapStagesByName(ownStages, defaults)].filter(([id, to]) => !to && inUse.get(id)) : [];
  const hasOwnEmail = Boolean(target.brandId && template?.source === "brand");
  const rows = editable ? [...list, null] : [];

  return (
    <div className="min-w-0 max-w-5xl space-y-5">
      <PageHeader title="Calendar" description="Promo project stages and the copy platform email, for the whole organization or one brand." />
      <Flash error={query.error} notice={query.notice} />

      <form method="get" action="/settings/calendar" className={`${box} flex flex-wrap items-center gap-3 p-4`}>
        <label htmlFor="cal-brand" className="text-sm font-semibold">
          Settings for
        </label>
        <select id="cal-brand" name="brand" defaultValue={target.brandId ?? "default"} className="pc-control min-h-11">
          <option value="default">Organization default</option>
          {viewer.brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          Show
        </Button>
        {target.brandId ? (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${hasOwnStages || hasOwnEmail ? "bg-[#eef4ff] text-[#1e3a8a]" : "bg-canvas text-muted"}`}>
            {hasOwnStages || hasOwnEmail ? "Has its own settings" : "Uses the organization default"}
          </span>
        ) : null}
        <p className="w-full text-xs text-muted">Brands without their own settings use the organization default.</p>
      </form>

      {viewer.canStages ? (
        <section id="stages" className={box} aria-labelledby="stages-heading">
          <div className="border-b border-line p-4">
            <h2 id="stages-heading" className="font-semibold">
              Promo project stages <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{target.name}</span>
            </h2>
            <p className="mt-1 text-sm text-muted">
              The stages a promo project moves through, in order (the stage pills in Calendar → Promo projects). The first stage is the Idea backlog. Closed stages drop out of the board when &quot;Upcoming only&quot; is on.
            </p>
          </div>

          {target.brandId && !hasOwnStages ? (
            <div className="space-y-3 p-4">
              <p className="text-sm">
                {target.name} uses the organization&apos;s list: {defaults.map((s) => s.name).join(", ")}.
              </p>
              <form action={ownStagesAction}>
                <input type="hidden" name="brand" value={target.brandId} />
                <Button type="submit" variant="secondary">
                  Use its own list
                </Button>
                <span className="ml-2 text-xs text-muted">Starts as a copy of the organization default.</span>
              </form>
            </div>
          ) : (
            <form action={saveStagesAction}>
              <input type="hidden" name="brand" value={target.brandId ?? "default"} />
              <input type="hidden" name="rows" value={rows.length} />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2 font-medium">Order</th>
                      <th className="px-3 py-2 font-medium">Color</th>
                      <th className="px-3 py-2 font-medium">Stage</th>
                      <th className="px-3 py-2 text-center font-medium">Launches the promo (only one)</th>
                      <th className="px-3 py-2 text-center font-medium">Opens the copy to the team</th>
                      <th className="whitespace-nowrap px-3 py-2 text-center font-medium">Closed</th>
                      {PROMO_DRAFTS_ENABLED ? <th className="px-3 py-2 text-center font-medium">Analyze the newest draft automatically</th> : null}
                      <th className="px-3 py-2 font-medium">Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s, i) => (
                      <tr key={s?.id ?? "new"} className="border-b border-line last:border-0">
                        <td className="px-3 py-2">
                          <input type="hidden" name={`id_${i}`} value={s?.id ?? ""} />
                          {/* "Analyze automatically" is hidden until drafts ship: keep the saved setting. */}
                          {!PROMO_DRAFTS_ENABLED && s?.autoAnalyze ? <input type="hidden" name={`auto_${i}`} value="1" /> : null}
                          <input type="number" name={`order_${i}`} defaultValue={i + 1} min={1} max={99} aria-label="Order" className="pc-control w-16" />
                        </td>
                        <td className="px-3 py-2">
                          <input type="color" name={`color_${i}`} defaultValue={s?.color ?? "#7f77dd"} aria-label="Color" className="h-9 w-10 cursor-pointer rounded border border-line" />
                        </td>
                        <td className="px-3 py-2">
                          <Input name={`name_${i}`} defaultValue={s?.name ?? ""} placeholder={s ? undefined : "+ Add a stage"} aria-label="Stage name" maxLength={60} />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input type="radio" name="launch" value={i} defaultChecked={Boolean(s?.isLaunch)} aria-label="Launches the promo" className={check} />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input type="checkbox" name={`opens_${i}`} value="1" defaultChecked={Boolean(s?.opensCopy)} aria-label="Opens the copy" className={check} />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input type="checkbox" name={`closed_${i}`} value="1" defaultChecked={Boolean(s?.isClosed)} aria-label="Closed" className={check} />
                        </td>
                        {PROMO_DRAFTS_ENABLED ? (
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" name={`auto_${i}`} value="1" defaultChecked={Boolean(s?.autoAnalyze)} aria-label="Analyze automatically" className={check} />
                          </td>
                        ) : null}
                        <td className="px-3 py-2">
                          {s ? (
                            <div className="group/remove flex flex-col gap-1">
                              {/* The "move its projects to" picker appears only once Remove is ticked (CSS, no script). */}
                              <label className="inline-flex items-center gap-1.5 text-xs">
                                <input type="checkbox" name={`remove_${i}`} value="1" className={check} /> Remove
                              </label>
                              {inUse.get(s.id) ? (
                                <select name={`target_${i}`} aria-label={`Move the projects in ${s.name} to`} className="pc-control hidden text-xs group-has-[input:checked]/remove:block" defaultValue="">
                                  <option value="">Move its {inUse.get(s.id) === 1 ? "1 project" : `${inUse.get(s.id)} projects`} to…</option>
                                  {list
                                    .filter((o) => o.id !== s.id)
                                    .map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.name}
                                      </option>
                                    ))}
                                </select>
                              ) : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
                <p className="text-xs text-muted">Change the Order numbers to reorder. To remove a stage that has projects, tick Remove and pick where its projects go.</p>
                <Button type="submit">Save stages</Button>
              </div>
            </form>
          )}

          {target.brandId && hasOwnStages ? (
            <form action={defaultStagesAction} className="space-y-3 border-t border-line p-4">
              <input type="hidden" name="brand" value={target.brandId} />
              {unmatched.length ? (
                <div className="space-y-2">
                  <p className="text-sm">These stages are not in the organization&apos;s list. Pick where their projects go:</p>
                  {unmatched.map(([id]) => {
                    const own = ownStages.find((s) => s.id === id)!;
                    return (
                      <label key={id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="w-40 font-medium">{own.name}</span>
                        <span className="text-muted">→</span>
                        <select name={`map_${id}`} className="pc-control" defaultValue="" required>
                          <option value="" disabled>
                            Pick a stage
                          </option>
                          {defaults.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              ) : null}
              <Button type="submit" variant="ghost" className="text-[#b42318]">
                ↺ Use the organization&apos;s stage list again
              </Button>
            </form>
          ) : null}
        </section>
      ) : null}

      {viewer.canEmail && template ? (
        <section id="email" className={box} aria-labelledby="email-heading">
          <div className="border-b border-line p-4">
            <h2 id="email-heading" className="font-semibold">
              Copy platform recipients and email <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{target.name}</span>
            </h2>
            <p className="mt-1 text-sm text-muted">
              Who gets a copy platform when a copywriter sends one in Copy tools, and what the email says. The sender can add or remove people each time. Emails go out through your organization&apos;s email set-up (Settings → Email).
              {target.brandId && !hasOwnEmail ? " This brand uses the organization default until you save its own." : ""}
            </p>
          </div>
          <form action={saveCopyEmailAction} className="space-y-4 p-4">
            <input type="hidden" name="brand" value={target.brandId ?? "default"} />
            <div>
              <Label htmlFor="ce-recipients">Usual recipients</Label>
              <Textarea id="ce-recipients" name="recipients" rows={3} defaultValue={template.recipients.join("\n")} placeholder="One email address per line" />
            </div>
            <div>
              <Label htmlFor="ce-subject">Subject</Label>
              <Input id="ce-subject" name="subject" maxLength={300} defaultValue={template.subject} />
            </div>
            <div>
              <Label htmlFor="ce-body">Body</Label>
              <Textarea id="ce-body" name="body" rows={10} maxLength={8000} defaultValue={template.body} />
            </div>
            <div className="text-xs text-muted">
              <p className="mb-1 font-medium">Words in double braces are filled in from the copy platform. The Word file &quot;COPY PLATFORM&quot; is always attached.</p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {PLATFORM_MERGE_FIELDS.map((f) => (
                  <li key={f.token}>
                    <code>{`{{${f.token}}}`}</code> {f.label}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-end">
              <Button type="submit">Save email</Button>
            </div>
          </form>
          {(target.brandId ? hasOwnEmail : template.saved) ? (
            <form action={resetCopyEmailAction} className="border-t border-line p-4">
              <input type="hidden" name="brand" value={target.brandId ?? "default"} />
              <Button type="submit" variant="ghost" size="sm">
                {target.brandId ? "↺ Use the organization default email" : "Back to the built-in wording"}
              </Button>
            </form>
          ) : null}
        </section>
      ) : null}

      <section className={`${box} p-4`} aria-labelledby="schedules-heading">
        <h2 id="schedules-heading" className="font-semibold">
          Publishing schedules
        </h2>
        <p className="mt-1 text-sm text-muted">
          How often each publication mails (weekdays, weekly, monthly…) is kept on its Publication Setup record, so the Calendar&apos;s Editorial planner can show the issues to plan.
        </p>
        <Link href="/settings/publication-setup" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent">
          Open Publication Setup →
        </Link>
      </section>
    </div>
  );
}
