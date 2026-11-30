import type { ReactNode } from "react";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import type { PromoVersionView, ScoringState } from "../view-types";
import { BAND_LABEL, BAND_TONE, lifecycle, monthLabel, shortDate, versionNote } from "./format";

const STATUS_TONE = { draft: "warn", live: "ok", retired: "neutral" } as const;

/** The strip under the headline: every draft and version, oldest to newest. */
export function LifecycleStrip({ versions, viewedId, scoring, versionHref }: { versions: PromoVersionView[]; viewedId: string | null; scoring: ScoringState; versionHref: (id: string) => string }) {
  if (versions.length === 0) return null;
  const ordered = lifecycle(versions);
  const newestId = ordered.at(-1)?.id;
  return (
    <nav aria-label="Versions" className="overflow-x-auto rounded-lg border border-line bg-white">
      <ol className="flex min-w-full divide-x divide-line">
        {ordered.map((v) => (
          <li key={v.id} className="min-w-[132px] flex-1">
            <Link
              href={versionHref(v.id)}
              aria-current={v.id === viewedId ? "true" : undefined}
              className={`block h-full px-3 py-2.5 hover:bg-canvas ${v.id === viewedId ? "bg-[#eef3ff]" : ""}`}
            >
              <span className="pc-break block text-sm font-semibold">{v.label}</span>
              <span className="block text-xs text-muted">{versionNote(v, scoring.state === "running" && v.id === newestId)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The Versions & drafts tab. */
export function VersionsList({ versions, viewedId, versionHref, addDraft }: { versions: PromoVersionView[]; viewedId: string | null; versionHref: (id: string) => string; addDraft?: ReactNode }) {
  const ordered = lifecycle(versions).reverse();
  return (
    <section className="rounded-lg border border-line bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Versions & drafts</h2>
          <p className="mt-1 text-sm text-muted">Every draft of this promo is a version here, never a separate promo, so its codes and results stay together.</p>
        </div>
        {addDraft}
      </div>
      {ordered.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No versions yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {ordered.map((v) => (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={versionHref(v.id)} className="pc-break font-semibold text-accent hover:underline">
                    {v.label}
                  </Link>
                  <Badge tone={STATUS_TONE[v.status]}>{v.status}</Badge>
                  {v.isPrimary ? <Badge tone="accent">primary</Badge> : null}
                  {v.id === viewedId ? <span className="text-xs text-muted">viewing</span> : null}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {[
                    `Added ${shortDate(v.createdAt)}`,
                    v.source,
                    v.wordCount != null ? `${v.wordCount.toLocaleString("en-US")} words` : null,
                    v.pageCount != null ? `${v.pageCount} pages` : null,
                    v.mailMonth ? `mails ${monthLabel(v.mailMonth)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <span className={`shrink-0 text-sm font-semibold ${v.predictionBand ? BAND_TONE[v.predictionBand].text : "text-muted"}`}>
                {v.predictionBand ? `${BAND_LABEL[v.predictionBand]} band` : "Not scored"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
