import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { deleteIssueAction, issueAssistAction } from "@/features/calendar/actions";
import { AssistPanel } from "@/features/calendar/assist-panel";
import { calendarPage } from "@/features/calendar/context";
import { listPublications, loadIssue } from "@/features/calendar/data";
import { count, ExternalLink, LinkButton, PromoLine, PubChip, RestrictionLabels, Section, Stat } from "@/features/calendar/ui";
import { projectTitle } from "@/features/promo-projects/data";
import { issueSendStats } from "@/features/calendar/send-stats";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { statsForCalendarIssues } from "@/features/miniblog/stats";
import { LINK_KIND_LABEL, byKind, formatPct } from "../../../../../../../../../../modules/miniblog/stats";
import { formatStat } from "../../../../../../../../../../modules/editorial/analytics";
import { ITEM_TYPE_BADGE, ITEM_TYPE_LABELS, itemTypeOf } from "../../../../../../../../../../modules/editorial/categories";
import { fmtDayFull, todayIn } from "../../../../../../../../../../modules/editorial/dates";

export default async function IssuePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; issueId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug, issueId } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const [loaded, publications] = await Promise.all([loadIssue(ctx.resolved.id, ctx.brand.id, issueId), listPublications(ctx.resolved.id, ctx.brand.id, true)]);
  if (!loaded) notFound();
  const { issue: i, mailDate } = loaded;
  const promo = await projectTitle(ctx.resolved.id, ctx.brand.id, i.promoProjectId);
  const pub = publications.find((p) => p.code === i.publicationCode);
  const postStats = (await statsForCalendarIssues(ctx.resolved.id, [i.id]).catch(() => new Map())).get(i.id) ?? null;
  const kinds = postStats ? byKind(postStats.links) : null;
  const sendAccess = await sendStatsAccess(slug);
  const sent = sendAccess.ok
    ? await issueSendStats({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, market: sendAccess.market, issue: { id: i.id, publicationCode: i.publicationCode, mailDate } }).catch((error: unknown) => {
        console.warn("[calendar] send stats not loaded", error);
        return null;
      })
    : null;

  return (
    <div className="max-w-4xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
            <PubChip code={i.publicationCode} color={pub?.color} /> {loaded.registryPublication?.name ?? pub?.name ?? "Unknown publication"}
          </p>
          <h2 className="mt-1 break-words [overflow-wrap:anywhere] text-2xl font-semibold tracking-tight">{i.title}</h2>
          <p className="mt-1 text-sm text-muted">
            {mailDate ? `Mails ${fmtDayFull(mailDate)}` : "No mail date"} · {i.status}
            {loaded.guru || i.writer ? ` · ${[loaded.guru?.name, i.writer].filter(Boolean).join(", ")}` : ""}
          </p>
          {itemTypeOf(i.issueType) !== "issue" || loaded.restrictions.length ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {/* A plain issue shows no type label, as in the List. */}
              {itemTypeOf(i.issueType) === "issue" ? null : (
                <span className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-semibold ${ITEM_TYPE_BADGE[itemTypeOf(i.issueType)]}`}>{ITEM_TYPE_LABELS[itemTypeOf(i.issueType)]}</span>
              )}
              <RestrictionLabels names={loaded.restrictions} />
            </p>
          ) : null}
          {i.schedulePublicationId ? (
            <p className="mt-1 text-xs text-muted">
              <span className="rounded bg-accent/10 px-1.5 py-0.5 font-semibold text-accent">From the schedule</span>{" "}
              {i.scheduleTouchedAt ? "Edited, so the schedule will not move or remove it." : "Changes to the publishing schedule move or remove it until someone edits it."}
            </p>
          ) : i.offScheduleAt ? (
            <p className="mt-1 text-xs">
              <span className="rounded bg-[#fef0c7] px-1.5 py-0.5 font-semibold text-[#93370d]">No longer on the schedule</span>{" "}
              <span className="text-muted">Its publishing schedule changed; it was kept because someone had edited it.</span>
            </p>
          ) : null}
        </div>
        {ctx.canWrite ? (
          <LinkButton href={`/editorial/issues/${i.id}/edit`} primary>
            Edit
          </LinkButton>
        ) : null}
      </header>

      {pub ? null : (
        <p className="rounded-lg bg-[#fff7e6] px-3 py-2 text-sm text-[#7a4b00]">
          The publication code &ldquo;{i.publicationCode}&rdquo; is not one of your publications.
          {ctx.canWrite ? (
            <>
              {" "}
              Pick the right one on{" "}
              <Link href="/settings/calendar?section=links" className="font-semibold underline">
                Settings → Calendar → Needs linking
              </Link>{" "}
              or with Edit.
            </>
          ) : null}
        </p>
      )}

      {postStats && kinds ? (
        <section className="rounded-xl border border-[#c7d7fe] bg-[#f5f8ff] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#1e3a8a]">Mini-Blog stats</h2>
            <Link href={`/mini-blog/${postStats.siteId}/posts/${postStats.postId}`} className="text-xs font-semibold text-accent">
              {postStats.siteName} post →
            </Link>
          </div>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="Views" value={count(postStats.views)} />
            <Stat label="Unique views" value={count(postStats.uniqueViews)} />
            <Stat label="Clicks" value={count(postStats.clicks)} />
            <Stat label="Unique clickers" value={count(postStats.uniqueClickers)} />
            <Stat label="CTR" value={formatPct(postStats.ctr)} />
          </dl>
          <p className="mt-3 text-xs text-muted">
            {(["ad", "cta", "content"] as const).map((kind) => `${LINK_KIND_LABEL[kind]} clicks: ${kinds[kind].clicks.toLocaleString("en-US")} (${kinds[kind].unique.toLocaleString("en-US")} unique)`).join(" · ")}. Live from the Mini-Blog; bots and previews are left out.
          </p>
        </section>
      ) : null}

      {sendAccess.ok ? (
        <section className="rounded-xl border border-[#abefc6] bg-[#f6fef9] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#054f31]">Send stats</h2>
            <span className="text-xs text-muted">From Reporting → Mailings</span>
          </div>
          {sent ? (
            <>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Stat label="Mailed" value={formatStat(sent.stats.mailed, "count")} />
                <Stat label="Open rate" value={formatStat(sent.stats.openRate, "pct")} />
                <Stat label="Click rate" value={formatStat(sent.stats.clickRate, "pct")} />
                <Stat label="Click-to-open" value={formatStat(sent.stats.clickToOpen, "pct")} />
                <Stat label="Revenue" value={formatStat(sent.stats.revenueCents / 100, "usd")} />
                <Stat label="Revenue / 1,000 mailed" value={formatStat(sent.stats.rpmCents == null ? null : sent.stats.rpmCents / 100, "usd")} />
              </dl>
              <ul className="mt-3 space-y-1 text-sm">
                {sent.sends.map((send) => (
                  <li key={send.id} className="break-words [overflow-wrap:anywhere] text-muted">
                    <Link href={`/reporting/mailings/${send.id}`} className="font-medium text-accent">
                      “{send.subject}”
                    </Link>{" "}
                    · {send.listName || send.listCode} · {count(send.mailed)} mailed
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted">
              {mailDate && mailDate <= todayIn()
                ? "No send matched yet. Sends match this issue by mail date and publication (the publication must be linked in the Publications registry); the subject line picks between issues mailed the same day."
                : "Stats show here after the issue is mailed and Reporting reads the mailing sheet (each morning)."}
            </p>
          )}
        </section>
      ) : null}

      <Section title="Details">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-muted">Subject lines</dt>
            <dd className="mt-1 space-y-1">{i.subjectLines.length ? i.subjectLines.map((line) => <p key={line} className="break-words [overflow-wrap:anywhere] font-medium">{line}</p>) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">Guru</dt>
            <dd className="font-medium">{loaded.guru?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">List</dt>
            <dd className="font-medium">{loaded.list?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">Offer</dt>
            <dd className="break-words [overflow-wrap:anywhere] font-medium">{i.offer ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">Promo</dt>
            <dd className="mt-1">
              <PromoLine promo={promo} stage={false} />
            </dd>
          </div>
          {i.tickers.length ? (
            <div>
              <dt className="text-muted">Tickers</dt>
              <dd className="font-medium">{i.tickers.join(", ")}</dd>
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <ExternalLink href={i.websiteLink}>Web version ↗</ExternalLink>
            <ExternalLink href={i.ctaLink}>Call-to-action link ↗</ExternalLink>
          </div>
        </dl>
        {i.notes ? <p className="mt-3 whitespace-pre-wrap break-words text-sm">{i.notes}</p> : null}
      </Section>

      {i.body ? (
        <Section title="Body or outline">
          <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed">{i.body}</div>
        </Section>
      ) : null}

      {ctx.canWrite ? (
        <Section title="Writing assistant">
          <AssistPanel issueId={i.id} action={issueAssistAction} />
        </Section>
      ) : null}

      {ctx.canWrite ? (
        <details className="rounded-xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-[#b42318]">Delete…</summary>
          <form action={deleteIssueAction} className="mt-3">
            <input type="hidden" name="issueId" value={i.id} />
            <Button type="submit" variant="danger">
              Move this issue to the trash
            </Button>
          </form>
        </details>
      ) : null}
    </div>
  );
}
