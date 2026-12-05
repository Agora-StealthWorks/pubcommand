import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { LinkButton, PubChip, Section } from "@/features/calendar/ui";
import { addProjectPersonAction, removeProjectAction, removeProjectPersonAction } from "@/features/promo-projects/actions";
import { StageSelect } from "@/features/promo-projects/stage-select";
import { loadProject, memberNames, projectForCalendarPromo, projectMembers } from "@/features/promo-projects/data";
import { draftAccess, holdsViewAll } from "@/features/promo-projects/draft-access";
import { countDrafts, listDrafts } from "@/features/promo-projects/drafts";
import { DraftsSection } from "@/features/promo-projects/drafts-section";
import { historyLine } from "@/features/promo-projects/history";
import { researchContext } from "@/features/research/context";
import { linkableResearch, linkedResearch } from "@/features/research/links";
import { ResearchCard } from "@/features/research/research-card";
import { fmtDayFull, todayIn } from "../../../../../../../../../../modules/editorial/dates";
import { projectDate } from "../../../../../../../../../../modules/editorial/projects";
import { itemCategoryLabel } from "../../../../../../../../../../modules/editorial/categories";

function when(d: Date): string {
  return fmtDayFull(todayIn("America/New_York", d));
}

/**
 * A promo project: its promo (title, publication, gurus), stage, drafts, people, dates, copy platform versions,
 * research, calendar items and history. Draft copy is shown only to people who may read it (draft-access.ts);
 * everyone else sees how many drafts there are and when the copy opens.
 */
export default async function PromoProjectPage({ params, searchParams }: { params: Promise<{ slug: string; projectId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, projectId } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const loaded = await loadProject(ctx.resolved.id, projectId);
  if (!loaded) {
    // An old Calendar promo link: open the project it became.
    const moved = await projectForCalendarPromo(ctx.resolved.id, projectId);
    if (moved) redirect(`/editorial/open?kind=project&id=${moved}`);
    notFound();
  }
  if (loaded.project.brandId !== ctx.brand.id) redirect(`/editorial/open?kind=project&id=${loaded.project.id}`);
  const members = ctx.canWrite ? await projectMembers(ctx.resolved.id) : [];
  const { project: p, promo, stage, stages, names } = loaded;
  const canSeeDrafts = draftAccess({ userId: ctx.effectiveUserId, viewAll: holdsViewAll(ctx.subject, ctx.scope), project: p }) !== null;
  const drafts = canSeeDrafts ? await listDrafts(ctx.resolved.id, p.id) : [];
  const draftCount = canSeeDrafts ? drafts.length : await countDrafts(ctx.resolved.id, p.id);
  const draftNames = canSeeDrafts ? await memberNames(ctx.resolved.id, drafts.map((d) => d.createdById)) : new Map<string, string>();
  const opensAt = stages.find((s) => s.opensCopy)?.name ?? null;
  const date = projectDate(p);
  // Research Extractor's own rules decide which linked research this person sees (none without Research Extractor).
  const researchCtx = await researchContext(slug);
  const research = researchCtx.ok
    ? { viewer: researchCtx.viewer, items: await linkedResearch(researchCtx.viewer, { promoProjectId: p.id }), linkable: await linkableResearch(researchCtx.viewer, { promoProjectId: p.id }) }
    : null;
  // Owners of the research this person may see (only those: names of research they cannot open are never loaded).
  const researchNames = research ? await memberNames(research.viewer.organizationId, research.items.map((r) => r.ownerId)) : new Map<string, string>();
  if (research) for (const r of research.items) if (r.ownerId === research.viewer.userId) researchNames.set(r.ownerId, "You");
  const name = (id: string | null | undefined) => (id ? (names.get(id) ?? "Someone") : "Someone");
  const copywriters = p.people.filter((x) => x.role === "copywriter");
  const shared = p.people.filter((x) => x.role !== "copywriter");
  const onProject = new Set(p.people.map((x) => x.userId));
  // The stepper shows the open stages and the launch stage, in order.
  const steps = stages.filter((s) => !s.isClosed || s.isLaunch);
  const at = steps.findIndex((s) => s.id === stage.id);
  const dates: [string, string | null, boolean][] = [
    ["Targeted", p.targetedDate, false],
    ["Launch", p.launchDate, p.launchEstimated],
  ];

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm">
            <Link href="/editorial/promos" className="text-accent hover:underline">
              Promo projects
            </Link>{" "}
            / <span className="text-muted">{promo.title}</span>
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            {loaded.publication?.code ? <PubChip code={loaded.publication.code} /> : null}
            <span className="text-muted">{loaded.publication?.name ?? "No publication yet"}</span>
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: `${stage.color}1f`, color: stage.color }}>
              {stage.name}
            </span>
          </p>
          <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{promo.title}</h2>
          <p className="mt-1 text-sm text-muted">{loaded.gurus.map((g) => g.name).join(", ") || "No guru yet"}</p>
        </div>
        {ctx.canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <StageSelect projectId={p.id} current={stage.id} stages={stages.filter((x) => canSeeDrafts || !x.isLaunch || loaded.promo.lifecycle !== "draft" || x.id === stage.id).map((x) => ({ id: x.id, name: x.name }))} />
            <LinkButton href={`/editorial/promos/${p.id}/edit`}>Edit</LinkButton>
          </div>
        ) : null}
      </header>

      <ol className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-white p-3" aria-label="Stages">
        {steps.map((s, i) => {
          const done = at >= 0 && i < at;
          const current = s.id === stage.id;
          return (
            <li key={s.id} className="flex min-w-24 flex-1 flex-col items-center gap-1 text-center text-xs" aria-current={current ? "step" : undefined}>
              <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold ${done ? "border-accent bg-accent text-white" : current ? "border-accent text-accent" : "border-line text-muted"}`}>
                {done ? "✓" : i + 1}
              </span>
              <span className={current ? "font-semibold" : "text-muted"}>{s.name}</span>
            </li>
          );
        })}
      </ol>
      {at < 0 ? <p className="text-sm text-muted">This project is in {stage.name} (a closed stage).</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
          <DraftsSection
            projectId={p.id}
            lifecycle={promo.lifecycle}
            canSee={canSeeDrafts}
            canWrite={ctx.canWrite}
            drafts={drafts}
            count={draftCount}
            opensAt={opensAt}
            names={draftNames}
            when={when}
          />
          <Section
            title="Copy platform"
            action={
              <Link href="/copy-tools/platforms" className="text-sm font-semibold text-accent">
                Copy tools →
              </Link>
            }
          >
            {loaded.platforms.length ? (
              <ul className="divide-y divide-line">
                {loaded.platforms.map((pl, i) => (
                  <li key={pl.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      <b>v{pl.versionNo}</b> · sent {pl.sentAt ? when(pl.sentAt) : ""}
                      {pl.sentById ? ` by ${name(pl.sentById)}` : ""}
                      {i === 0 ? <span className="ml-2 rounded-full bg-[#ecfdf3] px-2 py-0.5 text-xs font-semibold text-[#067647]">Current</span> : null}
                    </span>
                    <LinkButton href={`/copy-tools/platforms/${pl.id}`}>Open</LinkButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">
                No copy platform sent for this project.
                {p.copyPlatformUrl ? (
                  <>
                    {" "}
                    <a href={p.copyPlatformUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                      Open the linked platform ↗
                    </a>
                  </>
                ) : null}
              </p>
            )}
          </Section>

          {research ? (
            <ResearchCard
              items={research.items}
              linkable={research.linkable}
              target={{ promoProjectId: p.id }}
              back={`/editorial/promos/${p.id}`}
              names={researchNames}
              canCreate={research.viewer.canWrite && research.viewer.canCalendar}
            />
          ) : null}

          <Section
            title="Calendar"
            action={
              <span className="flex flex-wrap gap-2">
                {ctx.canWrite ? (
                  <LinkButton href={`/editorial/issues/new?${new URLSearchParams({ promo: p.id, ...(date.day ? { date: date.day } : {}), ...(loaded.publication?.code ? { pub: loaded.publication.code } : {}) }).toString()}`}>+ Add its launch send</LinkButton>
                ) : null}
                <LinkButton href="/editorial/calendar">Open calendar</LinkButton>
              </span>
            }
          >
            <ul className="divide-y divide-line text-sm">
              {date.day && !loaded.events.some((e) => e.id === p.launchEventId) ? (
                <li className="py-2">
                  <b>🚀 Launch</b>
                  <span className="block text-muted">
                    Promo launch · {fmtDayFull(date.day)}
                    {date.estimated ? <span className="ml-1.5 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
                  </span>
                </li>
              ) : null}
              {loaded.events.map((e) => (
                <li key={e.id} className="py-2">
                  <Link href={`/editorial/events/${e.id}`} className="font-medium text-accent hover:underline">
                    {e.id === p.launchEventId ? "🚀 Launch" : e.name}
                  </Link>
                  <span className="block text-muted">
                    {e.id === p.launchEventId ? "Promo launch" : (e.eventType ?? "Event")} · {e.eventDate ? fmtDayFull(e.eventDate) : "no date"}
                    {e.id === p.launchEventId && date.estimated ? <span className="ml-1.5 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
                  </span>
                </li>
              ))}
              {loaded.issues.map((i) => (
                <li key={i.id} className="py-2">
                  <Link href={`/editorial/issues/${i.id}`} className="font-medium text-accent hover:underline">
                    {i.title}
                  </Link>
                  <span className="block text-muted">
                    {itemCategoryLabel(i.issueType)} · {i.mailDate ? fmtDayFull(i.mailDate) : "no date"} · {i.publicationCode}
                  </span>
                </li>
              ))}
              {!date.day && !loaded.events.length && !loaded.issues.length ? <li className="py-2 text-muted">Nothing on the calendar yet. Link events and issues to this project from their forms.</li> : null}
            </ul>
          </Section>
        </div>

        <aside className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Section title="Dates">
            <dl className="space-y-2 text-sm">
              {dates.map(([label, value, est]) => (
                <div key={label} className="flex justify-between gap-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium">
                    {value ? fmtDayFull(value) : "—"}
                    {value && est ? <span className="ml-1.5 rounded bg-[#fef0c7] px-1 text-[11px] font-semibold text-[#93370d]">est.</span> : null}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between gap-2">
                <dt className="text-muted">In {stage.name} since</dt>
                <dd className="font-medium">{when(p.stageChangedAt)}</dd>
              </div>
              {p.format ? (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Format</dt>
                  <dd className="font-medium">{p.format}</dd>
                </div>
              ) : null}
            </dl>
            {p.hotlistPageUrl || p.promoFileUrl ? (
              <div className="mt-3 flex flex-col gap-1 text-sm">
                {p.hotlistPageUrl ? (
                  <a href={p.hotlistPageUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                    Hotlist page ↗
                  </a>
                ) : null}
                {p.promoFileUrl ? (
                  <a href={p.promoFileUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                    Promo file ↗
                  </a>
                ) : null}
              </div>
            ) : null}
            {p.notes ? <p className="mt-3 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{p.notes}</p> : null}
          </Section>

          <Section title="People">
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted">Owner</p>
                <p className="font-medium">{p.ownerId ? name(p.ownerId) : "—"}</p>
              </div>
              {[
                ["Copywriters", copywriters],
                ["Shared with", shared],
              ].map(([label, list]) => (
                <div key={label as string}>
                  <p className="text-xs text-muted">{label as string}</p>
                  {(list as typeof copywriters).length ? (
                    <ul className="mt-1 space-y-1">
                      {(list as typeof copywriters).map((person) => (
                        <li key={person.id} className="flex items-center justify-between gap-2">
                          <span>{name(person.userId)}</span>
                          {ctx.canWrite ? (
                            <form action={removeProjectPersonAction}>
                              <input type="hidden" name="projectId" value={p.id} />
                              <input type="hidden" name="personId" value={person.id} />
                              <button type="submit" className="min-h-9 px-2 text-xs text-muted hover:text-[#b42318]" aria-label={`Take ${name(person.userId)} off this project`}>
                                ✕
                              </button>
                            </form>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted">—</p>
                  )}
                </div>
              ))}
              {ctx.canWrite ? (
                <form action={addProjectPersonAction} className="space-y-2 border-t border-line pt-3">
                  <input type="hidden" name="projectId" value={p.id} />
                  <select name="userId" aria-label="Person" className="pc-control w-full" required defaultValue="">
                    <option value="" disabled>
                      Add a person…
                    </option>
                    {members
                      .filter((m) => !onProject.has(m.userId))
                      .map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name}
                          {m.copywriter ? " (Copywriter)" : ""}
                        </option>
                      ))}
                  </select>
                  <div className="flex gap-2">
                    <select name="role" aria-label="As" className="pc-control flex-1" defaultValue="copywriter">
                      <option value="copywriter">as copywriter</option>
                      <option value="editor">as editor</option>
                      <option value="viewer">shared with (can view)</option>
                    </select>
                    <Button type="submit" variant="secondary">
                      Add
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          </Section>

          {ctx.canWrite ? (
            <form action={removeProjectAction}>
              <input type="hidden" name="projectId" value={p.id} />
              <Button type="submit" variant="ghost" size="sm" className="text-[#b42318]">
                Take this project off the Calendar
              </Button>
            </form>
          ) : null}
        </aside>

        {/* Phones: Dates and People come before History. */}
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2">
          <Section title="History">
            <ul className="space-y-2 text-sm">
              {loaded.activity.map((a) => (
                <li key={a.id} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                  <span className="text-muted">{when(a.createdAt)}</span>
                  <span className="break-words [overflow-wrap:anywhere]">{historyLine(a, name(a.actorId))}</span>
                </li>
              ))}
              {loaded.activity.length === 0 ? <li className="text-muted">No history yet.</li> : null}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
