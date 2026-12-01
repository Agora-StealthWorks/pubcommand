import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { setPlaygroundBudget, startPlaygroundRun } from "@/features/promo-model/playground/actions";
import { DEFAULT_CAP_USD, formatUsd } from "@/features/promo-model/playground/cost";
import { loadPlaygroundPage, median } from "@/features/promo-model/playground/data";
import {
  agreementBand,
  agreementSentence,
  BAND_WORD,
  describeReaders,
  findYardstick,
  isYardstick,
  PART_LEGEND,
  PART_NAMES,
  PART_SHORT,
  PREDICTS_LABEL,
  readerName,
  REAL_RESULTS_NOTE,
  realResultsRange,
  realResultsValue,
  signed,
  versusYardstick,
  type Band,
} from "@/features/promo-model/playground/labels";
import { PLAYGROUND_PARTS, PRODUCTION_READER, STORED, type PlaygroundPart } from "@/features/promo-model/playground/models";
import { PlaygroundForm } from "@/features/promo-model/playground/playground-form";
import type { ExperimentRow } from "@/features/promo-model/playground/run";
import { REAL_RESULTS_MIN_N, type FullResults, type PartDelta, type ScreeningResults } from "@/features/promo-model/playground/score";
import { loadTracking } from "@/features/promo-model/run-brain";
import { InfoTip } from "@/features/promo-model/ui/info-tip";
import { RememberOpen } from "@/features/promo-model/ui/remember-open";
import { MIN_MEASURED } from "@/features/promo-model/tracking";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2 align-top";
const date = (d: Date) => d.toISOString().slice(0, 10);

function Delta({ d }: { d: PartDelta | undefined }) {
  if (!d || d.delta === null) return <span className="text-muted">—</span>;
  if (d.noise) return <span className="text-muted" title="Under 0.05: within noise, it means nothing">{signed(d.delta)} <span className="text-xs">within noise</span></span>;
  return (
    <span className={d.delta > 0 ? "font-semibold text-[#067647]" : "font-semibold text-[#912018]"} title={d.delta > 0 ? "Better than the current reader" : "Worse than the current reader"}>
      {signed(d.delta)}
    </span>
  );
}

const STATUS: Record<string, string> = { queued: "Queued", running: "Reading", done: "Done", failed: "Failed", stopped: "Stopped", capped: "Stopped at the cap" };

const PREDICTS_TIP =
  "How well this run's scores put the promos in the order they really sold: +1 = exactly the same order, 0 = no better than a coin toss. Averaged over five tests where the model learns only from earlier promos and predicts later ones. FE = front-end promos, BE = back-end promos. (Technically: Spearman rank correlation.)";
const CHANGE_TIP = "This run's \"Predicts real results\" minus the current reader's, on the same promos. Above zero is better. Differences under 0.05 are within noise (grey) and mean nothing.";
const REAL_TIP = `Screening only, and rough. The sample's promos that have a measured result (same-list pull from Reporting or the testbed) are scored with the production model's fixed weights from this run's answers, then compared with the order they really sold: +1 = the same order, 0 = a coin toss (Spearman). "Current reader" is the same check with our current reader's stored answers on the same promos. Greyed out below ${REAL_RESULTS_MIN_N} promos. ${REAL_RESULTS_NOTE}`;
const COPY_TIP = "The same check using only the copy part of the score: the readings of the promo's words, without the product's average and the judge.";
const BY_READING_TIP = `How well each reading on its own predicts sales. ${PART_LEGEND}`;
const CONSISTENCY_TIP =
  "Ask the same reader to read the same promo twice: how closely do the two sets of answers match? Higher is steadier. Only the full test reads twice; screening reads once, so it has no number.";
const AGREE_TIP =
  "How closely this model's answers to our questions follow the answers our current reader (Claude Opus 5.5) gave before. High = about as close as the current reader gets to itself (the yardstick row), Medium = somewhat lower, Low = much lower. Hover a bar for the number. No sales numbers are used.";
const JUDGE_TIP =
  "The head-to-head judge puts promos sent to the same lists in order. This is how closely its order follows the current judge's order. High / Medium / Low are compared with the yardstick row.";
const READERS_TIP = `Which AI model read each part of the promo. ${PART_LEGEND} "Stored answers" means that part kept the current reader's earlier answers (free).`;

const BAND_COLOR: Record<Band, string> = { high: "bg-[#12b76a]", medium: "bg-[#f79009]", low: "bg-[#f04438]" };
const BAND_TEXT: Record<Band, string> = { high: "text-[#067647]", medium: "text-[#b54708]", low: "text-[#912018]" };

/** One agreement number as a short bar plus a word; the number and a plain sentence on hover. */
function AgreementBar({ part, value, exact, yardstick, yardstickRow }: { part: PlaygroundPart; value: number | null; exact?: number | null; yardstick: number | null | undefined; yardstickRow: boolean }) {
  const band = yardstickRow ? null : agreementBand(value, yardstick);
  const rel = yardstickRow ? null : versusYardstick(value, yardstick);
  const sentence =
    agreementSentence(part, value, exact, yardstickRow ? undefined : yardstick) +
    (yardstickRow ? " (this row is the yardstick)" : rel && yardstick !== null && yardstick !== undefined ? `; ${rel} than the current reader's ${yardstick.toFixed(2)}` : "");
  const width = value === null ? 0 : Math.max(0, Math.min(1, value)) * 100;
  return (
    <span className="flex items-center gap-2" title={sentence}>
      <span className="w-16 shrink-0 text-xs font-medium text-ink">{PART_SHORT[part]}</span>
      <span className="relative h-2 w-16 shrink-0 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <span className={`absolute inset-y-0 left-0 rounded-full ${band ? BAND_COLOR[band] : "bg-[#667085]"}`} style={{ width: `${width}%` }} />
      </span>
      <span aria-hidden="true" className={`text-xs ${band ? `font-semibold ${BAND_TEXT[band]}` : "font-medium text-ink"}`}>
        {value === null ? "—" : yardstickRow ? "Yardstick" : band ? BAND_WORD[band] : "—"}
        {value !== null ? <span className="font-normal text-muted"> ({value.toFixed(2)})</span> : null}
      </span>
      {exact !== null && exact !== undefined ? <span aria-hidden="true" className="text-xs text-muted">{Math.round(exact * 100)}% identical</span> : null}
      <span className="sr-only">{sentence}</span>
    </span>
  );
}

/** "Matches real results" for a screening row: the run's number, the current reader's under it, the 90% ranges in the ⓘ; grey below the minimum. */
function RealResultsCell({ r }: { r: ScreeningResults | null }) {
  const m = r?.realResults;
  if (!m || !m.n) return <span className="text-xs text-muted" title="None of these promos has a measured result yet">—</span>;
  const enough = m.n >= REAL_RESULTS_MIN_N;
  const ranges = [
    realResultsRange(m.experiment) ? `This run: ${realResultsRange(m.experiment)}.` : "",
    realResultsRange(m.yardstick) ? `Current reader: ${realResultsRange(m.yardstick)}.` : "",
    enough ? "" : `Only ${m.n} promos have a measured result (under ${REAL_RESULTS_MIN_N}): greyed out.`,
    REAL_RESULTS_NOTE,
  ].filter(Boolean).join(" ");
  return (
    <span className={`flex flex-col gap-0.5 ${enough ? "" : "text-muted opacity-60"}`}>
      <span className={`tabular-nums ${enough ? "font-semibold text-ink" : ""}`}>
        {realResultsValue(m.experiment.r, m.n)} <InfoTip label="Matches real results: ranges" text={ranges} />
      </span>
      <span className="text-xs tabular-nums text-muted">Current reader {realResultsValue(m.yardstick.r, m.n)}</span>
    </span>
  );
}

function StatusCell({ e }: { e: ExperimentRow }) {
  const m = e.metrics;
  const progress = m.calls.total ? ` ${m.calls.done}/${m.calls.total}` : "";
  return (
    <span title={m.error ?? undefined}>
      {STATUS[m.status] ?? m.status}
      {m.status === "running" || m.status === "queued" ? <span className="text-xs text-muted">{progress}</span> : null}
      {m.error ? <span className="block max-w-[14rem] whitespace-normal text-xs text-[#912018]">{m.error}</span> : null}
    </span>
  );
}

const costPerPromo = (e: ExperimentRow) => (e.config.sample.n ? formatUsd(e.metrics.costUsd / e.config.sample.n) : "—");
const seconds = (e: ExperimentRow) => {
  const m = median(e.metrics.latencies ?? []);
  return m === null ? "—" : m.toFixed(1);
};
const selfText = (s: FullResults["selfAgreement"] | undefined) => {
  const parts = PLAYGROUND_PARTS.filter((p) => s?.[p] !== undefined && s?.[p] !== null);
  return parts.length ? parts.map((p) => `${PART_SHORT[p]} ${signed(s![p])}`).join(", ") : "—";
};
const screeningOf = (e: ExperimentRow | null | undefined) => (e?.metrics.results?.stage === "screening" ? (e.metrics.results as ScreeningResults) : null);

function Readers({ e }: { e: ExperimentRow }) {
  return (
    <>
      <span title={PLAYGROUND_PARTS.map((p) => `${PART_NAMES[p]}: ${readerName(e.config.models[p])}`).join("\n")}>{describeReaders(e.config.models)}</span>
    </>
  );
}

export default async function PromoModelPlaygroundPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; model?: string }> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const query = await searchParams;
  const isAdmin = staff.role === "SUPER_ADMIN" || staff.role === "ADMIN";
  const [page, tracking] = await Promise.all([loadPlaygroundPage(), loadTracking().catch(() => null)]);
  const { set } = page;
  const full = page.experiments.filter((e) => e.config.stage !== "screening");
  const screening = page.experiments.filter((e) => e.config.stage === "screening");
  const disabled = !page.openRouterKey
    ? "OpenRouter is not set up on this server: add OPENROUTER_API_BG_KEY (or OPENROUTER_API_KEY) in Railway to run tests."
    : !page.available
      ? "OpenRouter's model list could not be read just now; try again in a minute."
      : !set || set.problem
        ? (page.setError ?? set?.problem ?? "No promos to read.")
        : null;
  const winners = full.filter((e) => e.metrics.results?.stage === "full" && (e.metrics.results as FullResults).winner);
  const live = tracking?.report.rolling.all;

  // The yardstick: the current reader screened against its own stored answers (the noise floor).
  const yardRow = findYardstick(screening);
  const yard = screeningOf(yardRow);
  const yardValue = (part: PlaygroundPart): number | null | undefined => (part === "h2h" ? yard?.agreement.h2h?.rankAgreement : yard?.agreement[part]?.meanCorrelation);
  const yardR1 = yardValue("r1");
  // The example of a model "well below" the yardstick on the full reading (the lowest one tried).
  const lowest = screening
    .filter((e) => e !== yardRow && e.config.models.r1 !== STORED && e.config.models.r1 !== PRODUCTION_READER)
    .map((e) => ({ name: readerName(e.config.models.r1), v: screeningOf(e)?.agreement.r1?.meanCorrelation ?? null }))
    .filter((x): x is { name: string; v: number } => x.v !== null && agreementBand(x.v, yardR1) === "low")
    .sort((a, b) => a.v - b.v)[0];

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />

      <section className="max-w-4xl space-y-1 text-sm text-ink">
        <p>Try other AI models as the promo <strong>readers</strong> and see whether the model would predict sales better with their answers.</p>
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-accent">How it works ›</summary>
          <p className="mt-2">
            Each run re-reads promos through the same blind reader pipeline as production (the readers never see results), then scores them with the production
            model&apos;s method.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          <li>
            <strong className="text-ink">{set ? set.poolSize : 0} promos have copy and a result</strong>
            {set ? ` (${set.bySource.testbed} from the model's testbed, ${set.bySource.production + set.bySource.productionWithoutBaseline} from production)` : ""}.{" "}
            {set?.bySource.productionWithoutBaseline ? `${set.bySource.productionWithoutBaseline} of them have no stored production reading yet, so they cannot be compared; ` : ""}
            {set ? `${set.promos.length} can be used now.` : ""} The pool grows as copy is added.
          </li>
          <li>
            <strong className="text-ink">The four readings.</strong> {PART_LEGEND}
          </li>
          <li>
            <strong className="text-ink">Full test = the only number that counts.</strong> The five-period time split: for each of five dates the model is refitted on
            earlier promos and scores later ones, for the chosen readers and for the current reader&apos;s stored answers on the same promos. The result is how
            well the scores match real sales. Differences under 0.05 are noise and shown grey.
          </li>
          <li>
            <strong className="text-ink">Cost.</strong> One full pass of a top model over all 158 full scripts is about 2M input tokens (about $30–35 at $16 per million);
            two full runs need about $70. The cap is {formatUsd(DEFAULT_CAP_USD)} per run and the monthly budget {formatUsd(page.budget)} ({formatUsd(page.spent)} used
            this month); a platform admin can raise either. The estimate below uses each model&apos;s live OpenRouter price.
          </li>
          <li>
            <strong className="text-ink">{page.combinationsTried} reader combinations tried here</strong> (and about 71 model variants before the playground, on the
            same 158 promos). The more combinations are tried, the more likely one looks better by luck: treat a single win with care.
          </li>
          </ul>
        </details>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold">New run</h2>
        {set && set.promos.length ? (
          <PlaygroundForm
            action={startPlaygroundRun}
            sizes={set.sizes}
            groupSizes={set.groupSizes}
            choices={page.choices}
            pricing={page.pricing}
            isPlatformAdmin={isAdmin}
            monthLeftUsd={page.budget - page.spent}
            disabled={disabled}
            initialModel={query.model && page.choices.some((c) => c.id === query.model) ? query.model : undefined}
          />
        ) : (
          <p className="text-sm text-muted">{disabled}</p>
        )}
        <p className="mt-3 text-xs text-muted">
          Key in use: {page.openRouterKey ? `${page.openRouterKey.label} (${page.openRouterKey.name})` : "none (OpenRouter is not set up)"}
        </p>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Leaderboard: full tests{" "}
          <span className="font-normal text-muted">(does this reader predict sales better than our current reader, on the same promos?)</span>{" "}
          <InfoTip label={PREDICTS_LABEL} text={PREDICTS_TIP} />
        </h2>
        <ul className="divide-y divide-line sm:hidden">
          {full.length ? (
            full.map((e) => {
              const r = e.metrics.results?.stage === "full" ? (e.metrics.results as FullResults) : null;
              return (
                <li key={e.id} className={`space-y-1 px-4 py-3 text-sm ${r?.winner ? "bg-[#ecfdf3]" : ""}`}>
                  <div className="font-medium">
                    <Readers e={e} />
                    {r?.winner ? <span className="ml-1 rounded bg-[#067647] px-1.5 py-0.5 text-xs font-semibold text-white">beats current reader</span> : null}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted">{PREDICTS_LABEL}</dt>
                    <dd className="tabular-nums font-semibold">{signed(r?.experiment.parts.final.mean)}</dd>
                    <dt className="text-muted">Change vs current</dt>
                    <dd className="tabular-nums"><Delta d={r?.delta.final} /></dd>
                    <dt className="text-muted">Consistency (2 runs)</dt>
                    <dd>{selfText(r?.selfAgreement)}</dd>
                    <dt className="text-muted">Cost per promo</dt>
                    <dd className="tabular-nums">{costPerPromo(e)}</dd>
                    <dt className="text-muted">Runs</dt>
                    <dd className="tabular-nums">{e.config.runsPerPromo} × {r ? r.n : e.config.sample.n} promos</dd>
                  </dl>
                  <div className="text-xs">{date(e.createdAt)} · <StatusCell e={e} /></div>
                </li>
              );
            })
          ) : (
            <li className="px-4 py-3 text-sm text-muted">No full tests yet.</li>
          )}
        </ul>
        <div className="hidden sm:block">
        <TableScroll>
          <table className="w-full min-w-[68rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {(
                  [
                    ["Readers", READERS_TIP], ["Promos"], [PREDICTS_LABEL, PREDICTS_TIP], ["Change vs current", CHANGE_TIP], ["Copy only: predicts real results", COPY_TIP], ["Copy only: change", CHANGE_TIP],
                    ["Predicts real results by reading: Full · Second · Opening · Judge", BY_READING_TIP], ["Consistency (2 runs)", CONSISTENCY_TIP], ["Cost / promo"], ["Seconds per reading"], ["Date"], ["Status"],
                  ] as [string, string?][]
                ).map(([h, tip]) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                    {tip ? <> <InfoTip label={h} text={tip} /></> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {full.length ? (
                full.map((e) => {
                  const r = e.metrics.results?.stage === "full" ? (e.metrics.results as FullResults) : null;
                  const p = r?.experiment.parts;
                  return (
                    <tr key={e.id} className={r?.winner ? "bg-[#ecfdf3]" : undefined}>
                      <td className="min-w-[12rem] max-w-[18rem] whitespace-normal px-3 py-2 align-top">
                        <Readers e={e} />
                        {r?.winner ? <span className="ml-1 rounded bg-[#067647] px-1.5 py-0.5 text-xs font-semibold text-white">beats current reader</span> : null}
                        <span className="block text-xs text-muted" title={e.hypothesis}>{e.config.runsPerPromo} run{e.config.runsPerPromo === 1 ? "" : "s"} · {r ? `promos per period ${r.experiment.testSizes.join("/")}` : `${e.config.sample.n} of ${e.config.sample.pool}`}</span>
                      </td>
                      <td className={`${td} tabular-nums`}>{r ? r.n : e.config.sample.n}</td>
                      <td className={`${td} tabular-nums font-semibold`}>{signed(p?.final.mean)} <span className="text-xs font-normal text-muted">(FE {signed(p?.final.fe)}, BE {signed(p?.final.be)})</span></td>
                      <td className={`${td} tabular-nums`}><Delta d={r?.delta.final} /></td>
                      <td className={`${td} tabular-nums`}>{signed(p?.copy.mean)}</td>
                      <td className={`${td} tabular-nums`}><Delta d={r?.delta.copy} /></td>
                      <td className={`${td} tabular-nums`}>{p ? [p.full, p.second, p.opening, p.headToHead].map((x) => signed(x.mean)).join(" · ") : "—"}</td>
                      <td className={`${td} text-xs`}>{selfText(r?.selfAgreement)}</td>
                      <td className={`${td} tabular-nums`}>{costPerPromo(e)}</td>
                      <td className={`${td} tabular-nums`}>{seconds(e)}</td>
                      <td className={td}>{date(e.createdAt)}</td>
                      <td className={td}><StatusCell e={e} /></td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={12} className="px-3 py-3 text-sm text-muted">No full tests yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          <strong className="text-ink">{PREDICTS_LABEL}</strong> runs from 0 (a coin toss) to +1 (exactly the order they sold). <strong className="text-ink">Change vs current</strong>{" "}
          is this run minus the current reader on the same promos; under 0.05 it is grey (within noise). A run is marked &quot;beats current reader&quot; only when it
          is more than 0.05 better and wins on at least 4 of the 5 periods. Cost and time are what OpenRouter actually charged and took.
        </p>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
          Screening runs <span className="font-normal text-muted">(does a model answer our questions like our current reader? Plus a rough check against real results)</span>
        </h2>
        <RememberOpen storageKey="pc.promo-model.playground.how-to-read" className="border-b border-line bg-[#f5f8ff] px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-ink">How to read this</summary>
          <ul className="mt-2 max-w-4xl list-disc space-y-1.5 pl-5 text-ink">
            <li>
              Screening mainly checks whether a model answers our 50 questions the way our current reader (Claude Opus 5.5) does.
            </li>
            <li>
              Even our current reader, asked again, does not match its own earlier answers perfectly. Its own row, marked <strong>Current reader (yardstick)</strong>, shows
              how close is &quot;as good as it gets&quot;
              {yardR1 !== null && yardR1 !== undefined ? <>: here about <strong>{yardR1.toFixed(2)}</strong> on the full reading</> : null}. That is the noise floor.
              {yardRow ? null : <> No yardstick yet: run a screening with Claude Opus 5.5 for every reading to get one. Until then High / Medium / Low use fixed lines.</>}
            </li>
            <li>
              A model near the yardstick (<strong className="text-[#067647]">High</strong>) could replace it. One well below it (<strong className="text-[#912018]">Low</strong>)
              {lowest ? <>, like {lowest.name} on the full reading at {lowest.v.toFixed(2)},</> : null} answers differently. That is not necessarily worse, but it is riskier.
            </li>
            <li>
              <strong>Matches real results</strong> scores the screened promos that already have a measured result with the production model&apos;s fixed weights and
              compares their order with how they really sold (the current reader&apos;s number on the same promos is under it). {REAL_RESULTS_NOTE} Below {REAL_RESULTS_MIN_N}{" "}
              promos it is greyed out.
            </li>
            <li>
              Only the <strong>full test</strong> (all promos with results, read twice, the five-period test) says whether a model predicts sales better. For promising,
              cheaper models, click <strong>Run the full test with this reader</strong>.
            </li>
            <li>Cost and time are what OpenRouter actually charged and took. Readings: {PART_LEGEND}</li>
          </ul>
        </RememberOpen>
        <TableScroll>
          <table className="w-full min-w-[60rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {(
                  [
                    ["Readers", READERS_TIP], ["Promos"], ["Agrees with our current reader", AGREE_TIP], ["Judge agrees with current", JUDGE_TIP], ["Matches real results", REAL_TIP],
                    ["Consistency (2 runs)", CONSISTENCY_TIP], ["Cost / promo"], ["Seconds per reading"], ["Date"], ["Status"],
                  ] as [string, string?][]
                ).map(([h, tip]) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                    {tip ? <> <InfoTip label={h} text={tip} /></> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {screening.length ? (
                screening.map((e) => {
                  const r = screeningOf(e);
                  const isYard = e === yardRow;
                  const parts = r ? (["r1", "r2", "opening"] as const).filter((p) => r.agreement[p]) : [];
                  return (
                    <tr key={e.id} className={isYard ? "bg-[#f5f8ff]" : undefined}>
                      <td className="min-w-[12rem] max-w-[18rem] whitespace-normal px-3 py-2 align-top">
                        <Readers e={e} />
                        {isYard ? (
                          <span className="mt-0.5 block w-fit rounded bg-[#344054] px-1.5 py-0.5 text-xs font-semibold text-white">Current reader (yardstick)</span>
                        ) : isYardstick(e.config.models) ? (
                          <span className="mt-0.5 block text-xs text-muted">Current reader (an earlier check)</span>
                        ) : null}
                        {r && !isYard && e.config.models.r1 !== STORED && e.config.models.r1 !== PRODUCTION_READER ? (
                          <a href={`/promo-model/playground?model=${encodeURIComponent(e.config.models.r1)}`} className="mt-0.5 block text-xs font-medium text-accent">Run the full test with this reader →</a>
                        ) : null}
                      </td>
                      <td className={`${td} tabular-nums`}>{r?.n ?? e.config.sample.n}</td>
                      <td className={td}>
                        {parts.length ? (
                          <span className="flex flex-col gap-1">
                            {parts.map((p) => (
                              <AgreementBar key={p} part={p} value={r!.agreement[p]!.meanCorrelation} exact={r!.agreement[p]!.exactMatch} yardstick={yardValue(p)} yardstickRow={isYard} />
                            ))}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className={td}>
                        {r?.agreement.h2h ? (
                          <AgreementBar part="h2h" value={r.agreement.h2h.rankAgreement} yardstick={yardValue("h2h")} yardstickRow={isYard} />
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className={td}><RealResultsCell r={r} /></td>
                      <td className={`${td} text-xs text-muted`}>{selfText(r?.selfAgreement) === "—" ? "— (screening runs once)" : selfText(r?.selfAgreement)}</td>
                      <td className={`${td} tabular-nums`}>{costPerPromo(e)}</td>
                      <td className={`${td} tabular-nums`}>{seconds(e)}</td>
                      <td className={td}>{date(e.createdAt)}</td>
                      <td className={td}><StatusCell e={e} /></td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={10} className="px-3 py-3 text-sm text-muted">No screening runs yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </TableScroll>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          <strong className="text-ink">Matches real results:</strong> {REAL_RESULTS_NOTE}
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">New models to try</h2>
          {page.watch.newModels.length ? (
            <ul className="space-y-1 text-sm">
              {page.watch.newModels.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="font-medium">{m.name}</span> <span className="text-xs text-muted">{m.id}</span>
                  </span>
                  <span className="text-xs text-muted">
                    ${(m.promptPrice * 1e6).toFixed(2)} / ${(m.completionPrice * 1e6).toFixed(2)} per million tokens in/out · {Math.round(m.contextLength / 1000)}k context ·{" "}
                    <a href={`/promo-model/playground?model=${encodeURIComponent(m.id)}`} className="font-medium text-accent">Test it</a>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">None new since the last check.</p>
          )}
          <p className="mt-2 text-xs text-muted">
            Checked weekly (job promo-model.model-watch{page.watch.checkedAt ? `, last ${page.watch.checkedAt.slice(0, 10)}` : ", not run yet"}). Nothing is tested
            automatically: click Test it, then review the cost.
          </p>
        </section>

        <section className="min-w-0 rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">Fresh holdout: promos scored after the reader was chosen</h2>
          {live && live.status === "ok" ? (
            <p className="text-sm">
              Current reader ({tracking?.production?.id ?? "current model"}) predicts sales: <strong>{signed(live.r)}</strong>{" "}
              <span className="text-muted">(95% range {signed(live.low)} to {signed(live.high)}, n = {live.n})</span>
            </p>
          ) : (
            <p className="text-sm">
              Current reader: <strong>not enough yet</strong> <span className="text-muted">({live?.n ?? 0} of {MIN_MEASURED} promos scored before mailing have a 30-day result)</span>
            </p>
          )}
          <p className="mt-2 text-xs text-muted">
            The time split above is the unseen test. Newly mailed promos are a second one: only the current reader scores them, so a playground reader gets a
            live number only after it becomes the production reader.
          </p>
          {winners.length ? (
            <p className="mt-2 rounded-md bg-[#ecfdf3] px-3 py-2 text-xs text-ink">
              <strong>Proposal:</strong> make {describeReaders(winners[0]!.config.models)} the production reader. Switching production readers is a separate, explicit,
              audited admin change (the reader model in the scoring pipeline), never done from this page. Confirm it on newly mailed promos first.
            </p>
          ) : null}
        </section>
      </div>

      {isAdmin ? (
        <form action={setPlaygroundBudget} className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-white p-4 text-sm">
          <label className="block">
            <span className="text-muted">Monthly playground budget, $ (platform admins)</span>
            <input name="monthlyBudgetUsd" inputMode="numeric" defaultValue={page.budget} className="mt-1 block w-32 rounded-md border border-line px-2 py-1.5" />
          </label>
          <button type="submit" className="rounded-md border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">Save budget</button>
          <span className="text-xs text-muted">{formatUsd(page.spent)} used this month (spent this month, plus what queued and reading runs may still spend).</span>
        </form>
      ) : null}
    </div>
  );
}
