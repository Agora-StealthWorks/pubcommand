import { Badge, Button, Input, Label } from "@pubcommand/ui";
import type { ReactNode } from "react";
import { SubTabs } from "@/components/sub-tabs";
import { AutoRefresh } from "@/features/promos/auto-refresh";
import { InfoTip } from "./info-tip";
import type { PromoModelView, PromoPredictionView, ScoringState } from "../view-types";
import { AddDraftDialog } from "./add-draft-dialog";
import { BreakdownCard } from "./breakdown-card";
import { CopyFactors, FactorsAtAGlance } from "./copy-factors";
import type { PromoFormAction } from "./data";
import { BAND_LABEL, BAND_TONE, BUCKET_LABEL, GRADE_LEGEND, RERUN_NOTE, MORE_SECTIONS, letterGrade, RECORD_TABS, monthLabel, needsScore, ordinal, parseFactorFilter, percentileLine, pullRankLabel, rangeLine, resultLine, shortDate, toPercentile, viewedVersion, type FactorFilter, type MoreSection, type RecordTab } from "./format";
import { llmLine, promoModelName } from "../provenance";

export { MORE_SECTIONS, RECORD_TABS, resolveRecordTab, type MoreSection, type RecordTab } from "./format";
import { LifecycleStrip, VersionsList } from "./versions-list";
import { BUCKET_SOURCE_LABEL } from "../registry-core";
import { RegistryCard, type RegistryPicker } from "./registry-card";
import { formatMailDate, mailDateLabel, mailedAgainText } from "../directory-core";

export type RecordActions = { addDraft: PromoFormAction; scoreNow: PromoFormAction; updateBreakdown: PromoFormAction; setPromoModelFields: PromoFormAction; linkRegistry?: PromoFormAction };

export type PromoRecordProps = {
  view: PromoModelView;
  /** The promo's name in PubCommand (headers, dialog title). */
  title: string;
  /** e.g. "/promo-studio/<id>". */
  basePath: string;
  tab: RecordTab;
  /** ?version=, ?filter=, ?edit= */
  query: { version?: string; filter?: string; edit?: string };
  writable: boolean;
  actions: RecordActions;
  /** Panels the page renders with its existing data: Review and Results tabs, and More's sections (Documents, History…). */
  panels: Partial<Record<RecordTab | MoreSection, ReactNode>>;
  /** Counts shown beside a tab or a More section's name. */
  tabCounts?: Partial<Record<RecordTab | MoreSection, number>>;
  /** Chips beside the title (publisher, tier, type…). */
  chips?: ReactNode;
  /** Flash messages and notices, shown above the tabs. */
  notices?: ReactNode;
  downloadHref: string | null;
  /** More downloads beside it in the header: the uploaded original, the transcript as Word. */
  downloads?: { label: string; href: string }[];
  copyLabHref: string | null;
  /** The registry pickers' options while editing the links (?links=1), else null. */
  registryPicker?: RegistryPicker | null;
  /**
   * The promo has no copy yet (no version, no source text), e.g. a record made from Reporting results: a "Copy needed"
   * call to action with Add draft, and the real result when there is one.
   */
  copyNeeded?: { result: ReactNode | null } | null;
};

const linkButton = "inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas";

/** The promo record: headline block and prediction, lifecycle, actions, tabs. */
export function PromoRecord(props: PromoRecordProps) {
  const { view, title, basePath, tab, query, writable, actions, panels } = props;
  const viewed = viewedVersion(view.versions, query.version);
  const versionParam = query.version && viewed?.id === query.version ? query.version : undefined;
  const href = (params: Record<string, string | undefined>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ version: versionParam, ...params })) if (value) search.set(key, value);
    const qs = search.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const filter = parseFactorFilter(query.filter);
  const showScore = writable && needsScore(view);
  const addDraft = writable ? (
    <AddDraftDialog promoId={view.promoId} promoTitle={title} action={actions.addDraft} canScore={view.canScore} copyLabHref={props.copyLabHref} />
  ) : null;
  const copyNeeded = props.copyNeeded ?? null;

  return (
    <div className="space-y-4">
      <header className="space-y-3">
        <div className="min-w-0">
          <h1 className="pc-break text-2xl font-semibold tracking-tight">{title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            {view.product ? <span>{view.product}</span> : null}
            {view.bucket ? (
              <span className="inline-flex items-center gap-1">
                {/* The type is its publication's type (publication_types, e.g. "Back-end"), else its bucket (and a staff
                    override always shows as set). Never the analyzer's offer format: that is the "Format" chip. */}
                <Badge>{(view.typeSource !== "staff" ? view.registry?.publication?.typeLabel : null) ?? (view.bucket === "front_end" ? "Front-end" : "Back-end")}</Badge>

                {view.typeSource ? <span className="text-xs">{BUCKET_SOURCE_LABEL[view.typeSource]}</span> : null}
              </span>
            ) : view.ungraded ? (
              <span className="inline-flex items-center gap-1">
                <Badge>{view.ungraded.label}</Badge>
                <span className="text-xs">{view.ungraded.reason}</span>
              </span>
            ) : null}
            {view.registry?.publisher ? <span>· {view.registry.publisher.name}</span> : view.registry?.legacy.publisher ? <span className="italic" title="Not linked to the Publications registry yet">· {view.registry.legacy.publisher}</span> : null}
            {view.registry?.publication ? (
              <span>
                · {view.registry.publication.name}
                {view.registry.publication.code ? ` (${view.registry.publication.code})` : ""}
              </span>
            ) : null}
            {view.registry?.gurus.length ? <span>· {view.registry.gurus.map((g) => g.name).join(", ")}</span> : view.registry?.legacy.gurus.length ? <span className="italic" title="Not linked to the Publications registry yet">· {view.registry.legacy.gurus.join(", ")}</span> : null}
            {view.registry && (!view.registry.publisher || !view.registry.publication || !view.registry.gurus.length) && writable ? (
              <a href={`${basePath}?links=1#registry`} className="text-xs font-semibold text-accent hover:underline">
                Link to Publications
              </a>
            ) : null}
            {view.codes.map((c) => (
              <Badge key={`${c.kind}:${c.code}`} tone={c.code === view.creativeCode ? "accent" : "neutral"} title={c.kind}>
                {c.code}
              </Badge>
            ))}
            {view.mailDate ? (
              <span className={view.mailDate.source === "reporting" ? undefined : "italic"} title={view.mailDate.source === "reporting" ? "From Reporting: the earliest mail date of this promo's creative codes" : "Reporting has no mail date for this promo yet"}>
                · {mailDateLabel(view.mailDate)} {formatMailDate(view.mailDate.value)}
                {mailedAgainText(view.mailDate) ? ` · ${mailedAgainText(view.mailDate)}` : ""}
              </span>
            ) : viewed?.mailMonth ? (
              <span className="italic">· Planned mail date {monthLabel(viewed.mailMonth)}</span>
            ) : null}
            {writable && !view.creativeCode ? (
              <a href={`${basePath}?tab=versions#scoring-details`} className="text-xs font-semibold text-accent hover:underline">
                Add creative code
              </a>
            ) : null}
            {props.chips}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {copyNeeded ? null : addDraft}
          {showScore ? (
            <form action={actions.scoreNow}>
              <input type="hidden" name="promoId" value={view.promoId} />
              <input type="hidden" name="versionId" value={viewed?.id ?? ""} />
              <Button type="submit" variant="secondary">
                Score now
              </Button>
            </form>
          ) : null}
          {props.downloadHref ? (
            <a href={props.downloadHref} className={linkButton} title="The analysis as a Word document">
              Analysis (Word)
            </a>
          ) : null}
          {props.downloads?.map((d) => (
            <a key={d.href} href={d.href} className={linkButton}>
              {d.label}
            </a>
          ))}
        </div>
      </header>

      {copyNeeded ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fedf89] bg-[#fffaeb] p-4" aria-label="Copy needed">
          <div className="min-w-0">
            <h2 className="font-semibold text-[#93370d]">Copy needed: upload or paste the copy</h2>
            <p className="mt-0.5 text-sm text-[#93370d]">
              This promo has results but no copy yet. Add the copy so the model can read it and learn from how it did.
            </p>
            {copyNeeded.result ? <p className="mt-1 text-sm">{copyNeeded.result}</p> : null}
          </div>
          {addDraft}
        </section>
      ) : null}

      {/* Full width, one under the other: no empty column beside a tall card (the tabs start right below). */}
      <HeadlineBlock view={view} versionLabel={viewed?.label ?? null} />
      <PredictionCard prediction={view.prediction} scoring={view.scoring} canScore={view.canScore} canFix={writable} />

      <LifecycleStrip versions={view.versions} viewedId={viewed?.id ?? null} scoring={view.scoring} versionHref={(id) => href({ version: id, tab: tab === "breakdown" ? undefined : tab })} />

      {props.notices}

      <SubTabs
        active={tab}
        tabs={RECORD_TABS.map((t) => {
          const count = t.id === "factors" ? view.factors.length : t.id === "versions" ? view.versions.length : props.tabCounts?.[t.id];
          return { id: t.id, href: href({ tab: t.id === "breakdown" ? undefined : t.id }), label: count ? `${t.label} ${count}` : t.label };
        })}
      />

      {tab === "breakdown" ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <BreakdownCard
            breakdown={view.breakdown}
            promoId={view.promoId}
            versionId={viewed?.id ?? null}
            editing={query.edit === "1"}
            writable={writable}
            editHref={href({ edit: "1" })}
            cancelHref={href({})}
            action={actions.updateBreakdown}
          />
          <div className="space-y-4">
            <RegistryCard registry={view.registry} promoId={view.promoId} basePath={basePath} writable={writable && Boolean(actions.linkRegistry)} picker={props.registryPicker ?? null} action={actions.linkRegistry} />
            <FactorsAtAGlance factors={view.factors} allHref={href({ tab: "factors" })} />
          </div>
        </div>
      ) : null}

      {tab === "factors" ? (
        <CopyFactors
          factors={view.factors}
          filter={filter}
          filterHref={(f: FactorFilter) => href({ tab: "factors", filter: f === "all" ? undefined : f })}
          versionLabel={viewed?.label ?? null}
          baseline={view.gapBaseline?.product ?? null}
          product={view.product}
        />
      ) : null}

      {tab === "versions" ? (
        <div className="space-y-4">
          <VersionsList versions={view.versions} viewedId={viewed?.id ?? null} versionHref={(id) => href({ tab: "factors", version: id })} addDraft={addDraft} />
          {writable ? <ModelFieldsForm view={view} mailMonth={view.mailMonth !== undefined ? view.mailMonth : (viewed?.mailMonth ?? null)} action={actions.setPromoModelFields} /> : null}
        </div>
      ) : null}

      {tab === "results" ? (
        <div className="space-y-4">
          {view.prediction?.result ? <ResultSummary prediction={view.prediction} /> : null}
          {panels.results}
        </div>
      ) : null}

      {tab === "review" ? panels.review ?? null : null}

      {tab === "more" ? <MoreSections panels={panels} counts={props.tabCounts} /> : null}
    </div>
  );
}

/** More: Documents, Package, Copy, Details, Training (read-only) and History, one under the other, each with an anchor. */
function MoreSections({ panels, counts }: { panels: PromoRecordProps["panels"]; counts: PromoRecordProps["tabCounts"] }) {
  const shown = MORE_SECTIONS.filter((s) => panels[s.id] != null);
  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-1" aria-label="Sections">
        {shown.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="inline-flex min-h-9 items-center rounded-full border border-line bg-white px-3 text-xs font-semibold text-muted hover:text-ink">
            {s.label}
            {counts?.[s.id] ? ` ${counts[s.id]}` : ""}
          </a>
        ))}
      </nav>
      {shown.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-4 space-y-3">
          <h2 className="font-semibold">{s.label}</h2>
          {panels[s.id]}
        </section>
      ))}
    </div>
  );
}

/** The promo's own headline block from the viewed version. */
function HeadlineBlock({ view, versionLabel }: { view: PromoModelView; versionLabel: string | null }) {
  const { eyebrow, headline, subhead } = view.headline;
  const empty = !eyebrow && !headline && !subhead;
  return (
    <section className="rounded-lg border border-line bg-white px-4 py-3 sm:px-5">
      <p className="text-xs text-muted">
        Headline{versionLabel ? ` · ${versionLabel}` : ""}
        {empty ? <span> · appears here once the copy has been read.</span> : null}
      </p>
      {empty ? null : (
        <>
          {eyebrow ? <p className="pc-break mt-1.5 text-sm font-semibold text-[#b42318]">{eyebrow}</p> : null}
          {headline ? <p className="pc-break mt-1 text-xl font-bold leading-tight tracking-tight sm:text-2xl">{headline}</p> : null}
          {subhead ? <p className="pc-break mt-2 text-base leading-snug text-muted">{subhead}</p> : null}
        </>
      )}
    </section>
  );
}

function ScoringLine({ scoring }: { scoring: ScoringState }) {
  if (scoring.state === "running") {
    return (
      <p className="flex items-center gap-2 text-sm text-[#1e3a8a]">
        <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-[#1e3a8a] border-t-transparent" aria-hidden />
        <span className="min-w-0 flex-1">{scoring.step}</span>
        <span className="text-xs text-muted">
          <AutoRefresh />
        </span>
      </p>
    );
  }
  if (scoring.state === "failed") {
    return <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">Scoring failed: {scoring.reason}</p>;
  }
  return null;
}

/** The one place the page says scoring is not set up (the AI is not configured): one line, only for people who can act on it. */
function NotConfigured() {
  return <p className="text-xs text-muted">Scoring is off here: the AI is not set up for scoring yet.</p>;
}

/** Which models made this analysis: the Promo Analyzer model (the prediction's model version) and the LLMs per part. */
export function ProvenanceBox({ modelVersion, llms, review }: { modelVersion?: string | null; llms?: PromoPredictionView["llms"]; review?: string | null }) {
  return (
    <div className="rounded-md border border-line bg-canvas px-3 py-2 text-xs text-muted">
      <p className="font-semibold text-ink">How this was analyzed</p>
      {modelVersion !== undefined ? (
        <p className="mt-0.5">
          Promo Analyzer model: <span className="text-ink">{promoModelName(modelVersion)}</span>
        </p>
      ) : null}
      {llms?.length ? (
        <p className="mt-0.5">
          LLMs: <span className="text-ink">{llmLine(llms)}</span>
        </p>
      ) : null}
      {review ? (
        <p className="mt-0.5">
          Written copy review (Promo Analyzer), LLM: <span className="text-ink">{review}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Short labels for the three parts in the strip (the full name is in the ⓘ). */
const PART_SHORT: Record<string, string> = { product_average: "Product avg" };

/**
 * The prediction as one full-width strip: grade and band, the three parts as compact numbers (their explanations in
 * ⓘ tips), the result, and the badges. The grade legend and "How this was analyzed" fold under Details.
 */
export function PredictionCard({ prediction: p, scoring, canScore, canFix = false }: { prediction: PromoPredictionView | null; scoring: ScoringState; canScore: boolean; canFix?: boolean }) {
  if (!p) {
    return (
      <section className="space-y-2 rounded-lg border border-line bg-white px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold">Predicted pull</h2>
        <ScoringLine scoring={scoring} />
        {canScore && (scoring.state === "none" || scoring.state === "done") ? (
          <p className="text-sm text-muted">Not scored yet. Score it to get a blind prediction, frozen before mailing.</p>
        ) : null}
        {!canScore && canFix ? <NotConfigured /> : null}
      </section>
    );
  }
  const pct = toPercentile(p.percentile);
  const tone = BAND_TONE[p.band];
  const range = p.mode === "copy_only" ? (p.range ?? null) : null;
  const lowConfidence = `Low confidence: scored on the copy alone, with no product history. This is the model's weakest case.${
    range ? ` Of the ${range.n} test promos the copy scored most like this one, two in three landed between the ${ordinal(toPercentile(range.low))} and ${ordinal(toPercentile(range.high))} percentile.` : ""
  }`;
  return (
    <section className="space-y-3 rounded-lg border border-line bg-white px-4 py-3 sm:px-5" aria-label="Predicted pull">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2 className="mr-1 text-sm font-semibold">Predicted pull</h2>
        <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Blind · frozen {shortDate(p.scoredAt)}</span>
        {p.versionLabel ? <Badge>{p.versionLabel}</Badge> : null}
        {p.mode === "copy_only" ? (
          <span className="inline-flex items-center">
            <Badge tone="warn" title="No product history: scored on the copy alone">low confidence · copy only</Badge>
            <InfoTip label="low confidence" text={lowConfidence} />
          </span>
        ) : null}
        {p.backtest ? <Badge tone="warn" title="Scored after mailing, from old copy or without a future mail month: shown, but not used to track the model">backtest, not pre-mail</Badge> : null}
        {p.late ? <Badge tone="warn" title="Scored after the code's first sale">late: not tracked</Badge> : null}
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)_minmax(0,4fr)] md:items-stretch">
        <div className={`flex min-w-0 items-center gap-3 rounded-lg px-3 py-2 ${tone.box}`}>
          <div className="flex shrink-0 flex-col items-center justify-center pr-1" title="Letter grade: an easier way to read the same prediction (A = high, B = middle, C/D = low)">
            <p className={`text-3xl font-bold leading-none ${tone.text}`} aria-label={`Grade ${letterGrade(p.band, p.percentile)}`}>{letterGrade(p.band, p.percentile)}</p>
            <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Grade</p>
          </div>
          <div className="w-px shrink-0 self-stretch bg-current opacity-15" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className={`text-2xl font-bold leading-none ${tone.text}`}>{BAND_LABEL[p.band]}</p>
            {range ? (
              <p className="pc-break mt-1 text-xs text-muted">
                {rangeLine(range)} · {BUCKET_LABEL[p.bucket]} (point estimate {ordinal(pct)})
              </p>
            ) : (
              <p className="pc-break mt-1 text-xs text-muted">{percentileLine(p.percentile, p.bucket)}</p>
            )}
            {range ? (
              <div className="relative mt-1.5 h-1.5 rounded-full bg-white" role="img" aria-label={`Likely between ${toPercentile(range.low)} and ${toPercentile(range.high)} of 100; point estimate ${pct}`}>
                <div className="absolute inset-y-0 rounded-full bg-accent opacity-40" style={{ left: `${toPercentile(range.low)}%`, width: `${Math.max(2, toPercentile(range.high) - toPercentile(range.low))}%` }} />
                <div className="absolute inset-y-0 w-1 rounded-full bg-accent" style={{ left: `calc(${pct}% - 2px)` }} />
              </div>
            ) : (
              <div className="mt-1.5 h-1.5 rounded-full bg-white" role="img" aria-label={`${pct} of 100`}>
                <div className="h-1.5 rounded-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
        </div>
        <ul className="grid min-w-0 grid-cols-3 gap-2" aria-label="The three parts">
          {p.parts.map((part) => (
            <li key={part.key} className="flex min-w-0 flex-col justify-center rounded-md border border-line px-2.5 py-1.5">
              <p className="flex items-center justify-between gap-0.5 text-xs leading-tight text-muted sm:justify-start">
                <span className="min-w-0" title={part.label}>{PART_SHORT[part.key] ?? part.label}</span>
                <InfoTip label={part.label} text={part.detail} />
              </p>
              <p className="text-xl font-semibold leading-tight">{part.percentile == null ? "—" : ordinal(toPercentile(part.percentile))}</p>
            </li>
          ))}
        </ul>
        <div className="flex min-w-0 flex-col justify-center rounded-md border border-line px-3 py-1.5">
          {p.result ? (
            <>
              <p className="text-xs text-muted">Actual result · measured {shortDate(p.result.measuredAt)}</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-lg font-bold" title={`Same-list pull rank ${pullRankLabel(p.result.pullRank)} within ${BUCKET_LABEL[p.bucket]} promos (A = top third, B = middle, C/D = bottom third)`}>
                  {resultLine(p.result.pullRank)}
                </span>
                <Badge tone={p.result.landedInBand ? "ok" : "danger"}>{p.result.landedInBand ? "landed in its band" : "missed its band"}</Badge>
                {p.result.rerun ? <Badge tone="warn" title={RERUN_NOTE}>re-run</Badge> : null}
              </p>
            </>
          ) : (
            <p className="text-xs text-muted">Result: due about 30 days after first sale (pull rank on 3 or more lists).</p>
          )}
        </div>
      </div>
      {p.result?.rerun ? <p className="text-xs text-[#93370d]">{RERUN_NOTE}</p> : null}
      <ScoringLine scoring={scoring} />
      {!canScore && canFix ? <NotConfigured /> : null}
      <details className="group text-xs">
        <summary className="cursor-pointer py-1.5 font-semibold text-muted hover:text-ink">Details: grades and how this was analyzed</summary>
        <div className="mt-1 grid gap-2 md:grid-cols-2">
          <div className="space-y-2">
            {p.mode === "copy_only" ? <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-[#93370d]">{lowConfidence}</p> : null}
            <p className="text-muted">Grades: {GRADE_LEGEND}</p>
            <ul className="space-y-1 text-muted">
              {p.parts.map((part) => (
                <li key={part.key}>
                  <span className="font-semibold text-ink">{part.label}:</span> {part.detail}
                </li>
              ))}
            </ul>
          </div>
          <ProvenanceBox modelVersion={p.modelVersion} llms={p.llms} />
        </div>
      </details>
    </section>
  );
}

function ResultSummary({ prediction: p }: { prediction: PromoPredictionView }) {
  const r = p.result!;
  return (
    <section className="rounded-lg border border-line bg-white p-4 text-sm sm:p-5">
      <h2 className="font-semibold">Prediction vs result</h2>
      <p className="mt-1">
        Predicted <strong>{letterGrade(p.band, p.percentile)} · {BAND_LABEL[p.band]}</strong> ({p.mode === "copy_only" && p.range ? `${rangeLine(p.range)}, copy only` : percentileLine(p.percentile, p.bucket)}). Actual{" "}
        <strong title={`Same-list pull rank ${pullRankLabel(r.pullRank)}`}>{resultLine(r.pullRank)}</strong> within {BUCKET_LABEL[p.bucket]} promos, measured{" "}
        {shortDate(r.measuredAt)}: {r.landedInBand ? "it landed in its band." : "it missed its band."}
        {r.rerun ? ` ${RERUN_NOTE}` : ""}
      </p>
      <p className="mt-1 text-xs text-muted">
        Grades: {GRADE_LEGEND}
      </p>
    </section>
  );
}

/** Front-end/back-end, product, creative code and mail month: what the model scores against. */
function ModelFieldsForm({ view, mailMonth, action }: { view: PromoModelView; mailMonth: string | null; action: PromoFormAction }) {
  return (
    <form id="scoring-details" action={action} className="space-y-4 rounded-lg border border-line bg-white p-4 sm:p-5">
      <input type="hidden" name="promoId" value={view.promoId} />
      <div>
        <h2 className="font-semibold">Scoring details</h2>
        <p className="mt-1 text-sm text-muted">The prediction compares this promo with others in the same bucket and product. The publication type (front-end or back-end) comes from the promo&apos;s publication in Publications; pick one here only to override it.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <Label htmlFor="pm-bucket">Publication type</Label>
          {view.ungraded ? (
            <>
              <Input id="pm-bucket" value={view.ungraded.label} readOnly disabled />
              <p className="mt-1 text-xs text-muted">Set by its publication&apos;s type (Publications).</p>
            </>
          ) : (
            <select id="pm-bucket" name="bucket" className="pc-control" defaultValue={view.typeSource === "staff" ? (view.bucket ?? "") : ""}>
              <option value="">{view.bucket && view.typeSource !== "staff" ? `Automatic: ${view.bucket === "front_end" ? "front-end" : "back-end"} (${BUCKET_SOURCE_LABEL[view.typeSource ?? "promo_type"]})` : "Automatic (from its publication)"}</option>
              <option value="front_end">Front-end</option>
              <option value="back_end">Back-end</option>
            </select>
          )}
        </div>
        <div>
          <Label htmlFor="pm-product">Product</Label>
          <Input id="pm-product" value={view.product ?? ""} readOnly disabled placeholder="From the creative code" />
          <p className="mt-1 text-xs text-muted">The creative code&apos;s first three letters.</p>
        </div>
        <div>
          <Label htmlFor="pm-creative">Creative code</Label>
          <Input id="pm-creative" name="creativeCode" defaultValue={view.creativeCode ?? ""} maxLength={60} placeholder="e.g. TPU UNICORN - 1" />
          <p className="mt-1 text-xs text-muted">As in Reporting; spaces and punctuation are ignored. Results and the Mail date come from it.</p>
        </div>
        <div>
          <Label htmlFor="pm-month">Planned mail month</Label>
          <Input id="pm-month" name="mailMonth" type="month" defaultValue={mailMonth?.slice(0, 7) ?? ""} />
          <p className="mt-1 text-xs text-muted">Used only until Reporting has a mail date for the creative code.</p>
        </div>
      </div>
      <Button type="submit" variant="secondary">
        Save scoring details
      </Button>
    </form>
  );
}
