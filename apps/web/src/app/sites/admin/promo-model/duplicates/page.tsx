import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { resolveDuplicateFlagAction } from "@/features/promo-model/duplicate-actions";
import { listDuplicateFlags, STATUS_LABELS, type FlagCard, type FlagSide } from "@/features/promo-model/duplicate-review";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const day = (d: Date) => d.toISOString().slice(0, 10);
const BAND_LABELS: Record<string, string> = { low: "Low", middle: "Middle", high: "High" };
const RULE_LABELS: Record<string, string> = { near_text: "Near-identical text", same_title: "Same title", same_code: "Same creative code", same_code_placeholder: "Placeholder with the same creative code" };
const button = "inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas";

function scoreText(card: FlagCard): string {
  if (card.score == null) return "No score";
  if (card.scoreKind === "jev") return `Jev: ${Math.round(card.score * 100)}% that these are one creative`;
  return `Text similarity (Jaccard) ${card.score.toFixed(2)}`;
}

function Side({ side, label, suggested }: { side: FlagSide | null; label: string; suggested: boolean }) {
  if (!side) return <div className="rounded-lg border border-line p-3 text-sm text-muted">{label}: this promo no longer exists.</div>;
  return (
    <div className="min-w-0 rounded-lg border border-line p-3">
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <span className="text-xs font-semibold uppercase text-muted">{label}</span>
        {suggested ? <span className="rounded-full bg-[#ecfdf3] px-2 py-0.5 text-xs font-medium text-[#067647]">Suggested to keep</span> : null}
        {side.hasProject ? <span className="rounded-full bg-[#eef4ff] px-2 py-0.5 text-xs font-medium text-[#3538cd]" title="It has a promo project in the Calendar, so it is the one to keep.">Promo project: keep this one</span> : null}
        {side.mergedIntoId ? <span className="rounded-full bg-[#fffaeb] px-2 py-0.5 text-xs font-medium text-[#b54708]">Already merged</span> : null}
      </div>
      <h3 className="break-words text-sm font-semibold text-ink">{side.title}</h3>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-muted">Organization</dt>
        <dd className="min-w-0 break-words">{side.organization}</dd>
        <dt className="text-muted">Brand</dt>
        <dd className="min-w-0 break-words">{side.brand}</dd>
        <dt className="text-muted">Publisher</dt>
        <dd className="min-w-0 break-words">{side.publisher || "—"}</dd>
        <dt className="text-muted">Creative code</dt>
        <dd className="min-w-0 break-words">{side.creativeCodes.join(", ") || "—"}</dd>
        <dt className="text-muted">Created</dt>
        <dd className="tabular-nums">{day(side.createdAt)}</dd>
        <dt className="text-muted">Words</dt>
        <dd className="tabular-nums">{side.wordCount.toLocaleString("en-US")}</dd>
        <dt className="text-muted">Analyses</dt>
        <dd className="tabular-nums">{side.analyses}</dd>
        <dt className="text-muted">Prediction</dt>
        <dd>{side.band ? (BAND_LABELS[side.band] ?? side.band) : "Not scored"}</dd>
      </dl>
      <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-canvas p-2 text-xs leading-relaxed text-ink">
        {side.preview || "No copy."}
        {side.previewTruncated ? " …" : ""}
      </p>
    </div>
  );
}

function Actions({ card }: { card: FlagCard }) {
  const { left, right } = card;
  if (!left || !right) {
    return (
      <form action={resolveDuplicateFlagAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="flagId" value={card.id} />
        <input name="reason" placeholder="Reason (optional)" maxLength={500} className="min-h-9 min-w-0 flex-1 rounded-md border border-line px-2 text-sm" />
        <button type="submit" name="decision" value="not_duplicate" className={button}>Close: not a duplicate</button>
      </form>
    );
  }
  const winner = card.suggestedWinnerId ?? left.id;
  return (
    <form action={resolveDuplicateFlagAction} className="space-y-3">
      <input type="hidden" name="flagId" value={card.id} />
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <legend className="mb-1 text-xs font-semibold text-muted">Keep (for Merge and Link as version)</legend>
        {[left, right].map((side, i) => (
          <label key={side.id} className="inline-flex min-h-9 min-w-0 items-center gap-2">
            <input type="radio" name="winnerId" value={side.id} defaultChecked={side.id === winner} />
            <span className="min-w-0 break-words">
              {i === 0 ? "Left" : "Right"}: {side.title}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 text-sm">
          <span className="text-muted">Version status</span>
          <select name="versionStatus" defaultValue="retired" className="min-h-9 rounded-md border border-line bg-white px-2 text-sm">
            <option value="retired">Retired</option>
            <option value="live">Live</option>
          </select>
        </label>
        <input name="reason" placeholder="Reason (optional)" maxLength={500} className="min-h-9 min-w-0 flex-1 rounded-md border border-line px-2 text-sm" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="decision" value="merge" className={button} title="The other promo folds into the one you keep: its analyses, files, codes and versions move over.">
          Merge
        </button>
        <button type="submit" name="decision" value="version" className={button} title="Same promo, different version: the other promo's copy becomes a version of the one you keep, then it is merged.">
          Link as version
        </button>
        <button type="submit" name="decision" value="not_duplicate" className={button} title="Nothing changes, and this pair is never flagged again.">
          Not a duplicate
        </button>
      </div>
    </form>
  );
}

export default async function PromoModelDuplicatesPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; show?: string }> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const canResolve = platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain);
  const query = await searchParams;
  const show = query.show === "resolved" ? "resolved" : "open";
  const cards = await listDuplicateFlags({ show });
  const segment = (on: boolean) => `inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium ${on ? "bg-[#eef2ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`;

  return (
    <div className="min-w-0 space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        Promos the clean-up found to look alike but did not merge on its own. Compare them and choose: <strong>Merge</strong> (one promo), <strong>Link as version</strong> (the same promo, a different version: its copy is kept as a version) or <strong>Not a duplicate</strong> (never flagged again).
        {canResolve ? "" : " You can look; Master Brain access is needed to decide."}
      </p>
      <nav className="flex flex-wrap gap-1" aria-label="Show">
        <Link href="/promo-model/duplicates" className={segment(show === "open")} aria-current={show === "open" ? "page" : undefined}>Open</Link>
        <Link href="/promo-model/duplicates?show=resolved" className={segment(show === "resolved")} aria-current={show === "resolved" ? "page" : undefined}>Reviewed</Link>
      </nav>
      {cards.length === 0 ? (
        <p className="rounded-xl border border-line bg-white px-4 py-6 text-sm text-muted">{show === "open" ? "No possible duplicates to review." : "Nothing reviewed yet."}</p>
      ) : null}
      {cards.map((card) => (
        <section key={card.id} className="min-w-0 rounded-xl border border-line bg-white p-4">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold">{RULE_LABELS[card.rule] ?? card.rule}</span>
            <span className="text-muted">{scoreText(card)}</span>
            <span className="text-xs text-muted">Flagged {day(card.createdAt)}</span>
            {card.status !== "open" ? (
              <span className="text-xs text-muted">
                {STATUS_LABELS[card.status]}
                {card.reviewedAt ? ` ${day(card.reviewedAt)}` : ""}
                {card.reviewedBy ? ` by ${card.reviewedBy}` : ""}
                {card.reason ? ` · ${card.reason}` : ""}
              </span>
            ) : null}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Side side={card.left} label="Left" suggested={card.status === "open" && card.suggestedWinnerId === card.left?.id} />
            <Side side={card.right} label="Right" suggested={card.status === "open" && card.suggestedWinnerId === card.right?.id} />
          </div>
          {card.status === "open" && canResolve ? (
            <div className="mt-3 border-t border-line pt-3">
              <Actions card={card} />
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
