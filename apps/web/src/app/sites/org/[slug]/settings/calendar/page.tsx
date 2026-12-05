import { rawPrisma, withOrgContext } from "@pubcommand/db";
import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { loadPlatformTemplate } from "@/features/copy-tools/send";
import { loadStageRows } from "@/features/promo-projects/data";
import { defaultStagesAction, ownStagesAction, resetCopyEmailAction, saveCopyEmailAction, saveStagesAction } from "@/features/promo-projects/settings-actions";
import { calendarSettingsContext, settingsBrand } from "@/features/promo-projects/settings-context";
import { loadScheduleRows, type ScheduleRow } from "@/features/promo-projects/schedule-settings";
import { saveScheduleFromSettingsAction } from "@/features/promo-projects/schedule-settings-actions";
import { restrictionAction } from "@/features/promo-projects/restriction-settings-actions";
import { loadRestrictions, type Restriction } from "@/features/calendar/restrictions";
import { liveRestrictions } from "../../../../../../../../../modules/editorial/restrictions";
import { ScheduleCategoryEditors } from "@/features/pubsetup/schedule-categories";
import { parseItemCategory, type ItemCategory } from "../../../../../../../../../modules/editorial/categories";
import { PLATFORM_MERGE_FIELDS } from "../../../../../../../../../modules/copy-tools/platform";
import { effectiveStages, mapStagesByName } from "../../../../../../../../../modules/editorial/projects";
import { PROMO_DRAFTS_ENABLED } from "../../../../../../../../../modules/editorial/features";
import { HOLIDAY_LABELS, aheadLabel } from "../../../../../../../../../modules/editorial/schedule";
import { contrastInk } from "../../../../../../../../../modules/editorial/stages";
import { CUB_COLLECTOR_ENABLED } from "../../../../../../../../../modules/editorial/features";
import { TabLink } from "@/components/tab-link";
import { calendarPage } from "@/features/calendar/context";
import { needsLinkingCount } from "@/features/calendar/needs-linking";
import { CalendarSetupSectionView } from "@/features/calendar/setup-section";
import { CALENDAR_SETUP_SECTIONS, isCalendarSetupSection, type CalendarSetupSection } from "@/features/calendar/setup-sections";

export const metadata = { title: "Calendar settings" };

type Query = { brand?: string; edit?: string; at?: string; cat?: string; error?: string; notice?: string; mapping?: string; section?: string };

const box = "rounded-xl border border-line bg-white";
const check = "h-4 w-4";

/**
 * Settings → Calendar: promo project stages and the copy platform email, for the organization default or one brand
 * (a brand without its own uses the default). Publishing schedules belong to publications, so that section is per brand
 * only: it lists the brand's publications and edits each schedule on its Publication Setup record.
 *
 * Sub-tabs (`?section=`) hold the Calendar's setup, moved here from the old Calendar Setup tab: publications and
 * channels, needs linking, dropdown choices, CUB emails and trash. Those work on the brand the person is in and keep
 * the old Setup tab's access: anyone who can read the Calendar sees them (brand-scoped members included), and changes
 * need Calendar write access (the actions check it). The General tab (stages, email, schedules, restrictions) keeps
 * the Calendar settings rule; people without it see only the setup tabs.
 */
export default async function CalendarSettingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const query = await searchParams;
  const [viewer, cal] = await Promise.all([calendarSettingsContext(slug), calendarPage(slug)]);
  if (!viewer && !cal) return <Denied title="Only an admin can change Calendar settings" />;
  const linkCount = cal ? await needsLinkingCount(cal.resolved.id, cal.brand.id) : 0;
  const asked = isCalendarSetupSection(query.section) && (query.section !== "emails" || CUB_COLLECTOR_ENABLED) ? query.section : null;
  // Without Calendar settings the General tab is not theirs: they land on the first setup tab.
  const section: CalendarSetupSection | null = cal ? (asked ?? (viewer ? null : "publications")) : null;
  // The sub-tabs keep the brand picked for the General tab (?brand=).
  const brandParam: Record<string, string> = query.brand ? { brand: query.brand } : {};
  const tabHref = (key: string) => {
    const qs = new URLSearchParams({ ...brandParam, ...(key ? { section: key } : {}) }).toString();
    return qs ? `/settings/calendar?${qs}` : "/settings/calendar";
  };
  const tabs = [...(viewer ? [["", "General"] as const] : []), ...(cal ? CALENDAR_SETUP_SECTIONS : [])].filter(
    ([key]) => (key !== "emails" || CUB_COLLECTOR_ENABLED) && (key !== "links" || linkCount > 0 || section === "links"),
  );
  const subTabs =
    tabs.length > 1 ? (
      <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Calendar settings pages">
        {tabs.map(([key, label]) => (
          <TabLink
            key={key || "general"}
            href={tabHref(key)}
            exact
            query={{ section: key || null }}
            className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium"
            activeClassName="bg-accent text-white"
            inactiveClassName="border border-line bg-white hover:bg-canvas"
          >
            {key === "links" ? `${label} (${linkCount})` : label}
          </TabLink>
        ))}
      </nav>
    ) : null;
  if (cal && section) {
    return (
      <div className="min-w-0 max-w-5xl space-y-5">
        <PageHeader title="Calendar" description={`These settings are for ${cal.brand.name}. To change another brand, switch brands at the top of the app.`} />
        {subTabs}
        <Flash error={query.error} notice={query.notice} />
        <CalendarSetupSectionView ctx={cal} section={section} />
      </div>
    );
  }
  if (!viewer) return <Denied title="Only an admin can change Calendar settings" />;
  const target = settingsBrand(viewer, query.brand);
  const [stageRows, template, projectCounts, schedules, restrictions] = await Promise.all([
    loadStageRows(viewer.organizationId),
    viewer.canEmail ? loadPlatformTemplate(viewer.organizationId, target.brandId) : null,
    withOrgContext(rawPrisma(), viewer.organizationId, (tx) => tx.promoProject.groupBy({ by: ["stageId"], where: { organizationId: viewer.organizationId, deletedAt: null }, _count: { _all: true } })),
    viewer.canStages && target.brandId ? loadScheduleRows(viewer.organizationId, target.brandId) : null,
    viewer.canStages && target.brandId ? loadRestrictions(viewer.organizationId, target.brandId) : null,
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
      <PageHeader title="Calendar" description="Promo project stages, the copy platform email, publishing schedules and content restrictions, for the whole organization or one brand." />
      {subTabs}
      {/* Publishing schedule messages show in their section or row (`at`), not up here. */}
      {query.at ? null : <Flash error={query.error} notice={query.notice} />}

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

      <nav aria-label="Jump to a section" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {viewer.canStages ? (
          <a href="#stages" className="font-medium text-accent hover:underline">
            Promo project stages
          </a>
        ) : null}
        {viewer.canEmail && template ? (
          <a href="#email" className="font-medium text-accent hover:underline">
            Copy platform email
          </a>
        ) : null}
        {viewer.canStages ? (
          <a href="#schedules" className="font-medium text-accent hover:underline">
            Publishing schedules
          </a>
        ) : null}
        {viewer.canStages ? (
          <a href="#restrictions" className="font-medium text-accent hover:underline">
            Content restrictions
          </a>
        ) : null}
      </nav>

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

      {viewer.canStages ? (
        <section id="schedules" className={`${box} scroll-mt-4`} aria-labelledby="schedules-heading">
          <div className="border-b border-line p-4">
            <h2 id="schedules-heading" className="font-semibold">
              Publishing schedules <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{target.name}</span>
            </h2>
            <p className="mt-1 text-sm text-muted">How often each publication sends. Their slots go on the Calendar and show in the Editorial Calendar, where the ones still to plan are filled in.</p>
          </div>
          {query.at === "schedules" ? (
            <div className="px-4 pt-4">
              <Flash error={query.error} notice={query.notice} />
            </div>
          ) : null}
          {!target.brandId || !schedules ? (
            <p className="p-4 text-sm">Pick a brand above to see its publications&apos; schedules. Each publication has its own schedule, so there is no organization-wide one.</p>
          ) : !schedules.rows.length ? (
            <p className="p-4 text-sm">
              {target.name} has no publications yet. Add them in{" "}
              <Link href="/settings/publication-setup" className="font-semibold text-accent hover:underline">
                Publication Setup
              </Link>
              .
            </p>
          ) : (
            <ScheduleList brandId={target.brandId} rows={schedules.rows} writers={schedules.writers} editing={query.edit ?? null} editingCategory={parseItemCategory(query.cat)} message={query.at ? { at: query.at, error: query.error, notice: query.notice } : null} />
          )}
        </section>
      ) : null}
      {viewer.canStages ? (
        <section id="restrictions" className={`${box} scroll-mt-4`} aria-labelledby="restrictions-heading">
          <div className="border-b border-line p-4">
            <h2 id="restrictions-heading" className="font-semibold">
              Content restrictions <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{target.name}</span>
            </h2>
            <p className="mt-1 text-sm text-muted">Who a calendar item&apos;s content is for. Each item can have several (both Unlimited and Pro means it is for both). Pick them next to Type on the item&apos;s form.</p>
          </div>
          {query.at === "restrictions" ? (
            <div className="px-4 pt-4">
              <Flash error={query.error} notice={query.notice} />
            </div>
          ) : null}
          {!target.brandId || !restrictions ? (
            <p className="p-4 text-sm">Pick a brand above to see its list. Each brand has its own content restrictions.</p>
          ) : (
            <RestrictionList brandId={target.brandId} list={restrictions} />
          )}
        </section>
      ) : null}
      {viewer.canStages ? <p className="text-xs text-muted">The schedule lives on the publication&apos;s Publication Setup record. Market holidays follow the NYSE calendar.</p> : null}
    </div>
  );
}

const HOLIDAY_BADGE: Record<string, string> = {
  skip: "bg-[#fef0c7] text-[#b54708]",
  next: "bg-[#dbe7ff] text-[#1e3a8a]",
  keep: "bg-canvas text-muted",
};
const COLS = "lg:grid lg:grid-cols-[5.5rem_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(6.5rem,0.8fr)_10.5rem_5rem_minmax(0,1.2fr)_8.5rem] lg:items-center lg:gap-3";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The brand's publications with their schedules; the one being edited opens the schedule editor under its row. */
function ScheduleList({
  brandId,
  rows,
  writers,
  editing,
  editingCategory,
  message,
}: {
  brandId: string;
  rows: ScheduleRow[];
  writers: { id: string; name: string }[];
  editing: string | null;
  /** The part of the editor to open (Issue, Update or Livestream) after an error there. */
  editingCategory: ItemCategory | null;
  /** A save's message, shown on the row it is about (`at` = the publication id). */
  message: { at: string; error?: string; notice?: string } | null;
}) {
  const href = (edit?: string) => `/settings/calendar?${new URLSearchParams({ brand: brandId, ...(edit ? { edit } : {}) }).toString()}#${edit ? `sched-${edit}` : "schedules"}`;
  return (
    <div className="p-2 sm:p-3">
      <div className={`hidden border-b border-line px-2 pb-2 text-xs font-medium text-muted ${COLS}`} aria-hidden="true">
        <span>Code</span>
        <span>Publication</span>
        <span>Schedule</span>
        <span>Send time</span>
        <span>Market holidays</span>
        <span>Plan ahead</span>
        <span>Usual writer</span>
        <span />
      </div>
      <ul>
        {rows.map((r) => {
          const open = editing === r.id;
          const s = r.schedule && r.schedule.kind !== "none" ? r.schedule : null;
          return (
            <li key={r.id} id={`sched-${r.id}`} className="scroll-mt-4 border-b border-line last:border-0">
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-3 text-sm ${COLS} ${open ? "bg-canvas" : ""}`}>
                <span>
                  <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide" style={{ background: r.color, color: contrastInk(r.color) }}>
                    {r.code}
                  </span>
                </span>
                <span className="min-w-0 flex-1 font-semibold lg:flex-none">{r.name}</span>
                {s ? (
                  <>
                    <span className="w-full lg:w-auto">
                      {r.words}
                      {r.sendTime ? <span className="text-muted lg:hidden"> · {r.sendTime}</span> : null}
                    </span>
                    <span className="hidden whitespace-nowrap lg:inline">{r.sendTime || <span className="text-muted">No time set</span>}</span>
                    <span>
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${HOLIDAY_BADGE[s.holidays]}`}>{HOLIDAY_LABELS[s.holidays]}</span>
                    </span>
                    <span>
                      {aheadLabel(s)}
                      <span className="lg:hidden"> ahead</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      {r.writer ? (
                        <>
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a8a] text-[10px] font-bold text-white" aria-hidden="true">
                            {initials(r.writer)}
                          </span>
                          <span className="min-w-0 [overflow-wrap:normal]">{r.writer}</span>
                        </>
                      ) : (
                        <span className="text-muted">No usual writer</span>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="w-full text-muted lg:col-span-5 lg:w-auto">
                    {r.others.length ? "No issue schedule." : "No schedule."}{r.schedule?.note ? ` ${r.schedule.note}` : r.legacyFrequency ? ` Old frequency: “${r.legacyFrequency}”.` : ""}{r.others.length ? "" : " The Editorial Calendar shows no slots for it."}
                  </span>
                )}
                <span className="ml-auto lg:ml-0 lg:text-right">
                  {open ? (
                    <Link href={href()} className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white">
                      Editing ▴
                    </Link>
                  ) : (
                    <Link href={href(r.id)} aria-label={`${s || r.others.length ? "Edit" : "Set"} the schedules of ${r.name}`} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
                      {s || r.others.length ? "Edit" : "Set a schedule"}
                    </Link>
                  )}
                </span>
              </div>
              {r.others.length ? <p className="-mt-1.5 px-2 pb-3 text-xs text-muted">{r.others.join(" · ")}</p> : null}
              {message?.at === r.id ? (
                <div className="px-2 pb-2">
                  <Flash error={message.error} notice={message.notice} />
                </div>
              ) : null}
              {open ? (
                <div className="pb-3">
                  <ScheduleCategoryEditors
                    action={saveScheduleFromSettingsAction}
                    publicationId={r.id}
                    name={r.name}
                    schedules={r.schedules}
                    open={editingCategory}
                    writerId={r.writerId}
                    writers={writers}
                    legacyFrequency={r.legacyFrequency}
                    cancelHref={href()}
                    footnote="The schedule lives on the publication's Publication Setup record. Changing it here changes it there too."
                    hidden={{ brand: brandId }}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const smallBtn = "inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas disabled:opacity-40";

/** One brand's content restrictions: rename, move, remove (items keep it), bring back, add. */
function RestrictionList({ brandId, list }: { brandId: string; list: Restriction[] }) {
  const live = liveRestrictions(list);
  const removed = list.filter((r) => r.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="space-y-4 p-4">
      <ul className="divide-y divide-line rounded-lg border border-line">
        {live.map((r, i) => (
          <li key={r.id}>
            <form action={restrictionAction} className="flex flex-wrap items-center gap-2 p-2">
              <input type="hidden" name="brand" value={brandId} />
              <input type="hidden" name="id" value={r.id} />
              <Input name="name" defaultValue={r.name} maxLength={60} aria-label={`Name of ${r.name}`} className="w-full sm:w-64" />
              <Button type="submit" name="op" value="rename" variant="secondary">
                Rename
              </Button>
              <button type="submit" name="op" value="up" className={smallBtn} disabled={i === 0} aria-label={`Move ${r.name} up`}>
                ↑
              </button>
              <button type="submit" name="op" value="down" className={smallBtn} disabled={i === live.length - 1} aria-label={`Move ${r.name} down`}>
                ↓
              </button>
              <button type="submit" name="op" value="remove" className={`${smallBtn} text-[#b42318]`}>
                Remove
              </button>
            </form>
          </li>
        ))}
        {live.length === 0 ? <li className="p-3 text-sm text-muted">The list is empty. Add one below.</li> : null}
      </ul>
      <form action={restrictionAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="brand" value={brandId} />
        <Input name="name" placeholder="+ Add a content restriction" maxLength={60} aria-label="New content restriction" className="w-full sm:w-64" />
        <Button type="submit" name="op" value="add">
          Add
        </Button>
      </form>
      {removed.length ? (
        <div className="text-sm">
          <p className="text-muted">Removed (items that had them keep them):</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {removed.map((r) => (
              <li key={r.id}>
                <form action={restrictionAction} className="inline-flex items-center gap-2 rounded-md border border-dashed border-line px-2">
                  <input type="hidden" name="brand" value={brandId} />
                  <input type="hidden" name="id" value={r.id} />
                  <span className="text-muted line-through">{r.name}</span>
                  <button type="submit" name="op" value="restore" className="min-h-11 text-sm font-semibold text-accent hover:underline">
                    Bring back
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
