import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import type { CopyFactor } from "../view-types";
import { STATUS_LABEL, STATUS_TONE, factorStrength, factorValueText, filterFactors, groupFactors, heatStrip, movedBy, splitFactors, type FactorFilter } from "./format";
import { InfoTip } from "./info-tip";

const SEGMENT = ["bg-[#e6e9ef]", "bg-accent"] as const;
const HEAT = ["bg-[#eef0f4]", "bg-[#c7d7fe]", "bg-[#7c9cf0]", "bg-accent"] as const;

/** Strength as three segments (0..3). */
export function StrengthSegments({ level, label }: { level: number; label: string }) {
  return (
    <span className="inline-flex shrink-0 gap-0.5" role="img" aria-label={`${label}: ${level} of 3`}>
      {[1, 2, 3].map((n) => (
        <span key={n} className={`h-2 w-3.5 rounded-sm ${SEGMENT[n <= level ? 1 : 0]}`} />
      ))}
    </span>
  );
}

function StatusTag({ factor }: { factor: CopyFactor }) {
  return (
    <span className="inline-flex items-center gap-1">
      {factor.theme ? <Badge>{factor.theme}</Badge> : null}
      <Badge tone={STATUS_TONE[factor.status]}>{STATUS_LABEL[factor.status]}</Badge>
    </span>
  );
}

function FactorRow({ factor }: { factor: CopyFactor }) {
  const strength = factor.value.kind === "scale" ? factorStrength(factor) : null;
  const text = factorValueText(factor);
  return (
    <li className="flex items-center gap-3 border-b border-line py-2 last:border-b-0">
      <span className="pc-break min-w-0 flex-1 text-sm">
        {factor.direction !== 0 && factor.status !== "unproven" ? (
          <span className={factor.direction > 0 ? "text-[#067647]" : "text-[#b42318]"} aria-label={factor.direction > 0 ? "helps" : "hurts"}>
            {factor.direction > 0 ? "▲ " : "▼ "}
          </span>
        ) : null}
        {factor.label}
        <InfoTip label={factor.label} text={factor.help} />
        {factor.gap ? <span className="ml-1 text-xs font-semibold text-[#b54708]">gap</span> : null}
      </span>
      {strength != null ? <StrengthSegments level={strength} label={factor.label} /> : <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{text}</span>}
      <span className="shrink-0">
        <StatusTag factor={factor} />
      </span>
    </li>
  );
}

function FactorGroups({ factors }: { factors: CopyFactor[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {groupFactors(factors).map((g) => (
        <section key={g.group} className="rounded-lg border border-line bg-white p-4 sm:p-5">
          <h2 className="font-semibold">{g.label}</h2>
          <ul className="mt-2">
            {g.factors.map((f) => (
              <FactorRow key={f.key} factor={f} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const chip = (active: boolean) =>
  `inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ${active ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`;

/**
 * The Copy factors tab. By default only the factors that held when tested on their own; every other input sits under
 * a collapsed "Show all inputs (N)". The gaps filter shows only when the product has its own top-third baseline.
 */
export function CopyFactors({
  factors,
  filter,
  filterHref,
  versionLabel,
  baseline,
  product,
}: {
  factors: CopyFactor[];
  filter: FactorFilter;
  filterHref: (filter: FactorFilter) => string;
  versionLabel: string | null;
  /** The product the gaps compare against; null when it has no top-third baseline (gaps hidden). */
  baseline: string | null;
  product: string | null;
}) {
  const showGaps = filter === "gaps" && baseline !== null;
  const { held, rest } = splitFactors(factors);
  const gaps = filterFactors(factors, "gaps");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {held.length} factors held in testing · {factors.length} inputs in all{versionLabel ? ` · version: ${versionLabel}` : ""}
          {baseline ? ` · compared with ${baseline}'s top-third promos` : ""}
        </p>
        {baseline ? (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter factors">
            <Link href={filterHref("all")} aria-current={!showGaps ? "true" : undefined} className={chip(!showGaps)}>
              Held factors
            </Link>
            <Link href={filterHref("gaps")} aria-current={showGaps ? "true" : undefined} className={chip(showGaps)}>
              Gaps vs {baseline}&apos;s top third
            </Link>
          </div>
        ) : null}
      </div>
      {factors.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">No copy factors yet. They appear once this version has been scored.</p>
      ) : showGaps ? (
        gaps.length === 0 ? (
          <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">No gaps: on every held factor this version matches {baseline}&apos;s top-third promos.</p>
        ) : (
          <FactorGroups factors={gaps} />
        )
      ) : (
        <>
          {held.length ? <FactorGroups factors={held} /> : <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">None of this version&apos;s factors is one that held in testing.</p>}
          {rest.length ? (
            <details className="group rounded-lg border border-line bg-white">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold sm:px-5">
                <span>Show all inputs ({rest.length})</span>
                <span className="text-muted transition-transform group-open:rotate-90" aria-hidden="true">
                  ›
                </span>
              </summary>
              <div className="space-y-3 border-t border-line p-4 sm:p-5">
                <p className="text-sm text-muted">
                  Every other answer and count the model reads. They all count toward the score, but none of them held when tested on its own, or they were not tested on their own (offer, guarantee, call to action, testimonials and track record included).
                </p>
                <FactorGroups factors={rest} />
              </div>
            </details>
          ) : null}
        </>
      )}
      <p className="text-xs text-muted">
        &quot;Held&quot; means that, tested on its own, more of the factor went with better pull (▲) or worse pull (▼) within the same product, on promos the model had not seen. It is a pattern, not proof that changing a script raises pull: only a split test shows that. Tap ⓘ next to a factor for what the reader is asked and the evidence. Formatting counts (bullets, ellipses, capitals) are hidden: our promos are videos, so they only describe how the transcript was typed.
        {baseline ? ` "Gap" marks a held factor where this version is below ${baseline}'s top-third promos: the to-do list for the next draft.` : product ? ` Gaps are not shown: ${product} has too few earlier promos to compare with.` : ""}
      </p>
    </div>
  );
}

/** The overview's "at a glance" card: a heat strip per group and the held rules that moved it. */
export function FactorsAtAGlance({ factors, allHref }: { factors: CopyFactor[]; allHref: string }) {
  const rows = heatStrip(factors);
  const moved = movedBy(factors, 4);
  return (
    <section className="rounded-lg border border-line bg-white p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">Copy factors at a glance</h2>
        <span className="shrink-0 text-sm text-muted">{factors.length} detected</span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Shown once this version has been scored.</p>
      ) : (
        <>
          <div className="mt-3 space-y-3">
            {rows.map((row) => (
              <div key={row.label}>
                <p className="text-xs font-medium text-muted">{row.label}</p>
                <div className="mt-1 grid grid-cols-8 gap-1">
                  {row.cells.map((cell) => (
                    <span key={cell.key} title={`${cell.label}: ${cell.level} of 3${cell.hurts ? " (hurts)" : ""}`} className={`h-5 rounded-sm ${cell.hurts ? "bg-[#f4a69a]" : HEAT[cell.level]}`} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted">
            <span>
              <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-accent" />
              strength 0–3 (darker = stronger)
            </span>
            <span>
              <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#f4a69a]" />
              hurts
            </span>
          </p>
          {moved.length ? (
            <ul className="mt-3 space-y-1.5 text-sm">
              {moved.map((f) => (
                <li key={f.key} className="flex flex-wrap items-center gap-1.5">
                  <span className={f.direction > 0 ? "text-[#067647]" : "text-[#b42318]"} aria-label={f.direction > 0 ? "helps" : "hurts"}>
                    {f.direction > 0 ? "▲" : "▼"}
                  </span>
                  <span className="pc-break">{f.label}</span>
                  <Badge tone={STATUS_TONE[f.status]}>{STATUS_LABEL[f.status]}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      <Link href={allHref} className="mt-3 inline-block text-sm font-semibold text-accent hover:underline">
        All copy factors ›
      </Link>
    </section>
  );
}
