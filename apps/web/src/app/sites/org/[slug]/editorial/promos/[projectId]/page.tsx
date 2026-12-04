import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { LinkButton, PubChip, Section } from "@/features/calendar/ui";
import { addProjectPersonAction, moveProjectStageAction, removeProjectAction, removeProjectPersonAction } from "@/features/promo-projects/actions";
import { loadProject, projectForCalendarPromo, projectMembers } from "@/features/promo-projects/data";
import { fmtDayFull, isDay, todayIn } from "../../../../../../../../../../modules/editorial/dates";
import { projectDate } from "../../../../../../../../../../modules/editorial/projects";

function when(d: Date): string {
  return fmtDayFull(todayIn("America/New_York", d));
}

const ROLE_LABEL: Record<string, string> = { copywriter: "Copywriter", editor: "Editor", viewer: "Shared with" };

/** One line of a project's history, in plain words. */
function historyLine(a: { kind: string; field: string | null; fromValue: string | null; toValue: string | null; note: string | null }, who: string): string {
  const show = (v: string | null) => (v && isDay(v) ? fmtDayFull(v) : v);
  switch (a.kind) {
    case "created":
      return `${who} created the project${a.toValue ? ` in ${a.toValue}` : ""}`;
    case "imported":
      return a.note ?? "Moved here from the old Calendar promo list.";
    case "stage_changed":
      return `${who} moved it from ${a.fromValue ?? "—"} to ${a.toValue ?? "—"}${a.note ? ` (${a.note})` : ""}`;
    case "platform_sent":
      return `${who} sent copy platform ${a.toValue ?? ""}`.trim();
    case "shared":
      return `${who} added ${a.toValue ?? "someone"} (${ROLE_LABEL[a.field ?? ""] ?? a.field})`;
    case "unshared":
      return `${who} took ${a.fromValue ?? "someone"} off the project`;
    default:
      if (a.note) return a.note;
      return a.field ? `${who} changed ${a.field}${a.toValue ? ` to ${show(a.toValue)}` : ""}` : `${who} changed the project`;
  }
}

/**
 * A promo project: its promo (title, publication, gurus), stage, people, dates, copy platform versions, research,
 * calendar items and history. Draft copy comes next (the Drafts section).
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
  const date = projectDate(p);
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
            {promo.lifecycle === "draft" ? <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">Draft promo</span> : null}
          </p>
          <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{promo.title}</h2>
          <p className="mt-1 text-sm text-muted">{loaded.gurus.map((g) => g.name).join(", ") || "No guru yet"}</p>
        </div>
        {ctx.canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <form action={moveProjectStageAction} className="flex items-center gap-2">
              <input type="hidden" name="projectId" value={p.id} />
              <select name="stageId" defaultValue={stage.id} aria-label="Move to stage" className="pc-control min-h-11">
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    Move to: {s.name}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="secondary">
                Move
              </Button>
            </form>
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

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <Section title="Drafts" action={<span className="text-xs text-muted">{promo.lifecycle === "draft" ? "Draft promo" : "Live promo"}</span>}>
            <p className="text-sm text-muted">Draft copy (coming next): upload drafts, score each one with the Promo Analyzer, and launch the chosen one.</p>
          </Section>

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

          <Section title="Research projects">
            {loaded.research.length ? (
              <ul className="divide-y divide-line">
                {loaded.research.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/research/${r.id}`} className="font-medium text-accent hover:underline">
                      {r.name}
                    </Link>
                    <span className="text-muted">{name(r.ownerId)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No research linked yet. Research linked to the big idea moves here when its copy platform is sent.</p>
            )}
          </Section>

          <Section title="Calendar" action={<LinkButton href="/editorial/calendar">Open calendar</LinkButton>}>
            <ul className="divide-y divide-line text-sm">
              {date.day ? (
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
                    {e.name}
                  </Link>
                  <span className="block text-muted">
                    {e.eventType ?? "Event"} · {e.eventDate ? fmtDayFull(e.eventDate) : "no date"}
                  </span>
                </li>
              ))}
              {loaded.issues.map((i) => (
                <li key={i.id} className="py-2">
                  <Link href={`/editorial/issues/${i.id}`} className="font-medium text-accent hover:underline">
                    {i.title}
                  </Link>
                  <span className="block text-muted">
                    Issue · {i.mailDate ? fmtDayFull(i.mailDate) : "no date"} · {i.publicationCode}
                  </span>
                </li>
              ))}
              {!date.day && !loaded.events.length && !loaded.issues.length ? <li className="py-2 text-muted">Nothing on the calendar yet. Link events and issues to this project from their forms.</li> : null}
            </ul>
          </Section>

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

        <aside className="min-w-0 space-y-4">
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
      </div>
    </div>
  );
}
