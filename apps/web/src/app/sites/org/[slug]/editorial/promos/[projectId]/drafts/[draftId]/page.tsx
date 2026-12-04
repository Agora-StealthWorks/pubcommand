import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { UUID } from "@/features/calendar/context";
import { Section } from "@/features/calendar/ui";
import { analyzeDraftAction } from "@/features/promo-projects/draft-actions";
import { Button } from "@pubcommand/ui";
import { memberNames } from "@/features/promo-projects/data";
import { compareDrafts, readDraftAnalysis } from "@/features/promo-projects/draft-analysis";
import { draftViewer } from "@/features/promo-projects/draft-viewer";
import { listDrafts, loadDraft } from "@/features/promo-projects/drafts";
import { ChangeLine, scoreTone } from "@/features/promo-projects/drafts-section";
import { fmtDayFull, todayIn } from "../../../../../../../../../../../../modules/editorial/dates";

const BAND: Record<string, string> = { high: "High", middle: "Middle", low: "Low" };

/**
 * One draft of a promo project: its copy, its file, and its analysis (score, parts, strengths, what to work on and
 * the change since the previous analyzed draft). Only for people who may read the drafts (draft-access.ts).
 */
export default async function DraftPage({ params, searchParams }: { params: Promise<{ slug: string; projectId: string; draftId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, projectId, draftId } = await params;
  const query = await searchParams;
  if (!UUID.test(projectId) || !UUID.test(draftId)) notFound();
  const viewer = await draftViewer(slug, projectId);
  if (!viewer || !viewer.access) notFound();
  const { ctx, loaded } = viewer;
  const draft = await loadDraft(ctx.resolved.id, projectId, draftId);
  if (!draft) notFound();
  const all = await listDrafts(ctx.resolved.id, projectId);
  const older = all.filter((d) => d.versionNo < draft.versionNo).find((d) => d.analysis) ?? null;
  // The last finished analysis stays shown while a new run waits, runs or after it fails.
  const analysis = readDraftAnalysis(draft.analysis);
  const change = compareDrafts(older?.analysis ?? null, analysis);
  const names = await memberNames(ctx.resolved.id, [draft.createdById]);
  const day = fmtDayFull(todayIn("America/New_York", draft.createdAt));
  const busy = draft.analysisStatus === "queued" || draft.analysisStatus === "running";
  // Each run is six reader calls, so a second run sits here, behind the draft's own page.
  const analyzeButton =
    ctx.canWrite && !busy ? (
      <form action={analyzeDraftAction}>
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="draftId" value={draft.id} />
        <input type="hidden" name="from" value="draft" />
        <Button type="submit" variant="secondary">
          {analysis ? "Analyze again" : "Analyze"}
        </Button>
      </form>
    ) : null;

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <header className="min-w-0">
        <p className="text-sm">
          <Link href="/editorial/promos" className="text-accent hover:underline">
            Promo projects
          </Link>{" "}
          /{" "}
          <Link href={`/editorial/promos/${projectId}#drafts`} className="text-accent hover:underline">
            {loaded.promo.title}
          </Link>{" "}
          / <span className="text-muted">{draft.label}</span>
        </p>
        <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
          {draft.label}
          {draft.promoVersionId ? <span className="ml-2 align-middle rounded-full bg-[#ecfdf3] px-2 py-0.5 text-xs font-semibold text-[#067647]">Live copy</span> : null}
        </h2>
        <p className="mt-1 break-words text-sm text-muted [overflow-wrap:anywhere]">
          Uploaded by {draft.createdById ? (names.get(draft.createdById) ?? "someone") : "someone"} · {day} · {draft.wordCount.toLocaleString("en-US")} words
          {draft.file ? (
            <>
              {" "}
              ·{" "}
              <a href={`/editorial/promos/${projectId}/drafts/${draft.id}/file`} className="text-accent hover:underline">
                Download {draft.filename ?? "the file"}
              </a>
            </>
          ) : null}
        </p>
        {draft.note ? <p className="mt-1 break-words text-sm [overflow-wrap:anywhere]">“{draft.note}”</p> : null}
      </header>

      <Section title="Analysis" action={analyzeButton}>
        {analysis && (busy || draft.analysisStatus === "failed") ? (
          <p className="mb-2 text-xs text-muted">
            {busy ? "Analyzing again… this score stays until the new one is ready." : `The new analysis did not finish (${draft.analysisError ?? "try again"}). This is the last score.`}
          </p>
        ) : null}
        {analysis ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-flex h-12 min-w-14 items-center justify-center rounded-lg px-3 text-2xl font-bold tabular-nums ${scoreTone(analysis.score)}`}>{analysis.score}</span>
              <div>
                <p className="font-semibold">Copy score {analysis.score} out of 100 · {BAND[analysis.band] ?? analysis.band}</p>
                <p className="text-muted">{analysis.bucketNote ?? `Read as a ${analysis.bucket === "back_end" ? "back-end" : "front-end"} promo.`}</p>
              </div>
            </div>
            {change && older ? <ChangeLine change={change} previous={older.label} /> : null}
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {analysis.groups.map((g) => (
                <div key={g.key} className="rounded-lg border border-line p-2">
                  <dt className="text-xs text-muted">{g.label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{g.score ?? "—"}<span className="text-xs font-normal text-muted"> / 10</span></dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-[#067647]">Works well</p>
                <ul className="mt-1 list-disc pl-5">{analysis.strengths.length ? analysis.strengths.map((s) => <li key={s}>{s}</li>) : <li className="text-muted">Nothing stands out yet.</li>}</ul>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#b42318]">Work on</p>
                <ul className="mt-1 list-disc pl-5">{analysis.workOn.length ? analysis.workOn.map((s) => <li key={s}>{s}</li>) : <li className="text-muted">Nothing stands out.</li>}</ul>
              </div>
            </div>
            <details className="text-xs text-muted">
              <summary className="cursor-pointer">How the score is worked out</summary>
              <p className="mt-1">
                The Promo Analyzer&apos;s readers read the draft, and the score compares it with past promos of the same type (out of 100): full reading {analysis.parts.full} · second reading {analysis.parts.second} · opening{" "}
                {analysis.parts.opening} · style {analysis.parts.traits}. The analysis stays with this draft: it is not in the Promo Analyzer or the Brain.
              </p>
            </details>
          </div>
        ) : (
          <p className="text-sm text-muted">
            {draft.analysisStatus === "queued" || draft.analysisStatus === "running"
              ? "Analyzing… this takes a few minutes."
              : draft.analysisStatus === "failed"
                ? `The analysis did not finish: ${draft.analysisError ?? "try again"}.`
                : "Not analyzed yet."}
          </p>
        )}
      </Section>

      <Section title="Copy">
        <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words font-sans text-sm leading-6 [overflow-wrap:anywhere]">{draft.text}</pre>
      </Section>
    </div>
  );
}
