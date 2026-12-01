import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import type { CopyFactor } from "../view-types";
import { STATUS_LABEL, STATUS_TONE, factorStrength, factorValueText, filterFactors, groupFactors, heatStrip, movedBy, type FactorFilter } from "./format";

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
  // Counted traits carry their book as the tag, the way writers know them.
  if (factor.group === "traits" && factor.source && factor.status === "unproven") return <Badge>{factor.source}</Badge>;
  return (
    <Badge tone={STATUS_TONE[factor.status]} title={factor.status === "unproven" ? "Counts toward the prediction through the model; not yet tested on its own as a rule." : undefined}>
      {STATUS_LABEL[factor.status]}
    </Badge>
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
        {factor.gap ? <span className="ml-1.5 text-xs font-semibold text-[#b54708]">gap</span> : null}
      </span>
      {strength != null ? <StrengthSegments level={strength} label={factor.label} /> : <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{text}</span>}
      <span className="shrink-0">
        <StatusTag factor={factor} />
      </span>
    </li>
  );
}

const FILTERS: { id: FactorFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "held", label: "Held rules only" },
  { id: "gaps", label: "Gaps vs top third" },
];

/** The Copy factors tab: filter chips and one card per group. */
export function CopyFactors({ factors, filter, filterHref, versionLabel, product }: { factors: CopyFactor[]; filter: FactorFilter; filterHref: (filter: FactorFilter) => string; versionLabel: string | null; product: string | null }) {
  const groups = groupFactors(filterFactors(factors, filter));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {factors.length} factors{versionLabel ? ` · version: ${versionLabel}` : ""}
          {product ? ` · compared with ${product}'s top-third promos` : ""}
        </p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter factors">
          {FILTERS.map((f) => (
            <Link
              key={f.id}
              href={filterHref(f.id)}
              aria-current={f.id === filter ? "true" : undefined}
              className={`inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ${f.id === filter ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`}
            >
              {f.label}
            </Link>
          ))}
        </div>
      </div>
      {factors.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">No copy factors yet. They appear once this version has been scored.</p>
      ) : groups.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">{filter === "gaps" ? "No gaps: on every held factor this version matches its product's top-third promos." : "No held rules among this version's factors."}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.map((g) => (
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
      )}
      <p className="text-xs text-muted">
        Every factor here is part of the analysis and counts toward the prediction through the model. &quot;Held&quot; means it was also tested on its own and held on promos the readers had not studied; &quot;in the score&quot; means it counts, but has not been tested on its own yet. Formatting counts (bullets, ellipses, capitals) are hidden: our promos are videos, so they only describe how the transcript was typed. &quot;Gap&quot; marks a held
        factor where this version is below its product&apos;s top-third promos: the to-do list for the next draft.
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
