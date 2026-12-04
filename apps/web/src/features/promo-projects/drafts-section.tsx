import { Button } from "@pubcommand/ui";
import { AutoRefresh } from "../promos/auto-refresh";
import { LinkButton, Section } from "../calendar/ui";
import { analyzeDraftAction, goLiveAction, removeDraftAction, uploadDraftAction } from "./draft-actions";
import { ROW_GROUPS, type DraftAnalysis, type DraftChange } from "./draft-analysis";
import { lockedLine } from "./draft-access";
import type { DraftRow } from "./drafts";

/** Score colours: green from 75, amber from 50, red below. */
export function scoreTone(score: number): string {
  return score >= 75 ? "bg-[#ecfdf3] text-[#067647]" : score >= 50 ? "bg-[#fef0c7] text-[#93370d]" : "bg-[#fee4e2] text-[#b42318]";
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0";
}

/** Big idea, Lead, Proof and Close out of 10 (analyses made before Proof and Close were split show what they have). */
export function GroupLine({ analysis }: { analysis: DraftAnalysis }) {
  const shown = analysis.groups.some((g) => (ROW_GROUPS as readonly string[]).includes(g.key)) ? analysis.groups.filter((g) => (ROW_GROUPS as readonly string[]).includes(g.key)) : analysis.groups;
  const parts = shown.filter((g) => g.score !== null).map((g) => `${g.label} ${g.score}`);
  const lines = parts.reduce<string[][]>((acc, part, i) => (i % 2 ? (acc[acc.length - 1]!.push(part), acc) : [...acc, [part]]), []);
  return (
    <span className="text-xs leading-5 text-muted">
      {lines.map((line) => (
        <span key={line[0]} className="block whitespace-nowrap">
          {line.join(" · ")}
        </span>
      ))}
    </span>
  );
}

export function ChangeLine({ change, previous }: { change: DraftChange; previous: string }) {
  return (
    <p className="text-xs text-muted">
      <b className={change.score > 0 ? "text-[#067647]" : change.score < 0 ? "text-[#b42318]" : ""}>{signed(change.score)}</b> since {previous}
      {change.better.length ? <> · Better: {change.better.join(", ")}</> : null}
      {change.worse.length ? <> · Weaker: {change.worse.join(", ")}</> : null}
    </p>
  );
}

type Props = {
  projectId: string;
  lifecycle: string;
  canSee: boolean;
  canWrite: boolean;
  drafts: DraftRow[];
  count: number;
  opensAt: string | null;
  names: Map<string, string>;
  when: (d: Date) => string;
};

/**
 * The project page's Drafts card. People who may read the drafts see each draft with its score, the change since
 * the previous one, Open, Analyze, Upload and Go Live. Everyone else sees how many drafts there are and when the
 * copy opens to the team (never the copy).
 */
export function DraftsSection({ projectId, lifecycle, canSee, canWrite, drafts, count, opensAt, names, when }: Props) {
  const badge = <span className="text-xs text-muted">{lifecycle === "draft" ? "Draft promo" : "Live promo"}</span>;
  if (!canSee) {
    return (
      <div id="drafts">
        <Section title="Drafts" action={badge}>
          <p className="rounded-lg border border-[#c7d7fe] bg-[#eef4ff] px-4 py-5 text-center text-sm text-[#1e3a8a]">
            🔒 {count ? (count === 1 ? "1 draft so far. " : `${count} drafts so far. `) : null}
            {lockedLine(opensAt)}
          </p>
        </Section>
      </div>
    );
  }
  const running = drafts.some((d) => d.analysisStatus === "queued" || d.analysisStatus === "running");
  const name = (id: string | null) => (id ? (names.get(id) ?? "someone") : "someone");
  return (
    <div id="drafts">
      <Section title="Drafts" action={badge}>
        {drafts.length ? (
          <ul className="divide-y divide-line">
            {drafts.map((d, i) => {
              const previous = drafts.slice(i + 1).find((x) => x.analysis)?.label ?? "the previous draft";
              return (
                <li key={d.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-3">
                  <div className="w-full min-w-0 text-sm sm:w-auto sm:flex-1">
                    <p className="break-words [overflow-wrap:anywhere]">
                      <b>{d.label}</b> · uploaded by {name(d.createdById)} · {when(d.createdAt)}
                      {d.live ? <span className="ml-2 rounded-full bg-[#ecfdf3] px-2 py-0.5 text-xs font-semibold text-[#067647]">Live copy</span> : null}
                    </p>
                    <p className="break-words text-muted [overflow-wrap:anywhere]">
                      {d.filename ?? "Pasted copy"} · {d.wordCount.toLocaleString("en-US")} words
                    </p>
                    {d.note ? <p className="mt-0.5 break-words text-muted [overflow-wrap:anywhere]">“{d.note}”</p> : null}
                    {d.change ? <ChangeLine change={d.change} previous={previous} /> : null}
                    {d.analysisStatus === "queued" || d.analysisStatus === "running" ? (
                      <p className="text-xs text-muted">
                        Analyzing… <AutoRefresh everyMs={8000} />
                      </p>
                    ) : null}
                    {d.analysisStatus === "none" && !d.analysis ? <p className="text-xs text-muted">Not analyzed yet.</p> : null}
                    {d.analysisStatus === "failed" ? <p className="text-xs text-[#b42318]">The analysis did not finish: {d.analysisError ?? "try again"}</p> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {d.analysis ? (
                      <>
                        <span className={`inline-flex h-9 min-w-11 items-center justify-center rounded-md px-2 text-base font-bold tabular-nums ${scoreTone(d.analysis.score)}`} title="Copy score out of 100">
                          {d.analysis.score}
                        </span>
                        <GroupLine analysis={d.analysis} />
                      </>
                    ) : canWrite && i > 0 && d.analysisStatus !== "queued" && d.analysisStatus !== "running" ? (
                      <form action={analyzeDraftAction}>
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="draftId" value={d.id} />
                        <Button type="submit" variant="secondary">
                          Analyze
                        </Button>
                      </form>
                    ) : null}
                    <LinkButton href={`/editorial/promos/${projectId}/drafts/${d.id}`}>Open</LinkButton>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">No drafts yet. Upload the first draft when the copywriter has one.</p>
        )}

        {canWrite ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {drafts.length && !running && !drafts[0]!.analysis ? (
              <form action={analyzeDraftAction}>
                <input type="hidden" name="projectId" value={projectId} />
                <Button type="submit">Analyze newest draft</Button>
              </form>
            ) : null}
            <details className="group w-auto open:w-full sm:open:w-auto">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">+ Upload draft</summary>
              <form action={uploadDraftAction} className="mt-2 space-y-2 rounded-lg border border-line bg-canvas p-3 text-sm sm:w-[28rem]">
                <input type="hidden" name="projectId" value={projectId} />
                <label className="block">
                  <span className="text-xs text-muted">Word or PDF file</span>
                  <input type="file" name="file" accept=".docx,.pdf" className="mt-1 block w-full text-sm" />
                </label>
                <label className="block">
                  <span className="text-xs text-muted">…or paste the copy</span>
                  <textarea name="text" rows={4} className="pc-control mt-1 w-full" placeholder="Paste the full draft here" />
                </label>
                <label className="block">
                  <span className="text-xs text-muted">What changed (optional)</span>
                  <input name="note" maxLength={300} className="pc-control mt-1 w-full" placeholder="New lead, shorter close…" />
                </label>
                <Button type="submit">Upload draft</Button>
              </form>
            </details>
            {lifecycle === "draft" && drafts.length ? (
              <details className="w-auto open:w-full sm:open:w-auto">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-md border border-[#067647] bg-white px-3 text-sm font-semibold text-[#067647] hover:bg-[#ecfdf3]">Go Live…</summary>
                <form action={goLiveAction} className="mt-2 space-y-2 rounded-lg border border-line bg-canvas p-3 text-sm sm:w-[28rem]">
                  <input type="hidden" name="projectId" value={projectId} />
                  <p>The promo goes live with the draft you pick: everyone in the organization can read it, and the project moves to the launch stage.</p>
                  <select name="draftId" aria-label="Draft to publish" className="pc-control w-full" defaultValue={drafts[0]!.id}>
                    {drafts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                        {d.analysis ? ` (${d.analysis.score})` : ""}
                      </option>
                    ))}
                  </select>
                  <Button type="submit">Go Live with this draft</Button>
                </form>
              </details>
            ) : null}
            {drafts.length ? <span className="ml-auto text-xs text-muted">Scores from the Promo Analyzer, out of 100.</span> : null}
          </div>
        ) : null}
        {canWrite && drafts.length ? (
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer">Remove a draft</summary>
            <ul className="mt-1 space-y-1">
              {drafts
                .filter((d) => !d.live)
                .map((d) => (
                  <li key={d.id}>
                    <form action={removeDraftAction} className="flex items-center gap-2">
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="draftId" value={d.id} />
                      <span>{d.label}</span>
                      <button type="submit" className="min-h-9 px-2 text-[#b42318] hover:underline">
                        Remove
                      </button>
                    </form>
                  </li>
                ))}
            </ul>
          </details>
        ) : null}
      </Section>
    </div>
  );
}
