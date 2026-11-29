import Link from "next/link";
import { ArticleBody, appName } from "@/features/platform-support/view";
import type { ChangelogItem } from "./load";

function longDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

/** The changelog, newest first: simple summary, app tags (filter links to `basePath?app=`) and "Read more" for the technical detail. */
export function ChangelogList({ entries, basePath }: { entries: ChangelogItem[]; basePath: string }) {
  return (
    <ol className="space-y-3">
      {entries.map((entry) => (
        <li key={entry.slug} id={entry.slug} className="scroll-mt-6 rounded-lg border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{longDate(entry.date)}</p>
          <h2 className="mt-1 text-base font-semibold">{entry.title}</h2>
          <p className="mt-1 text-sm">{entry.summary}</p>
          {entry.apps.length ? (
            <p className="mt-2 flex flex-wrap gap-1.5">
              {entry.apps.map((id) => (
                <Link key={id} href={`${basePath}?app=${encodeURIComponent(id)}`} className="rounded-full bg-canvas px-2 py-0.5 text-xs text-muted hover:text-ink">
                  {appName(id)}
                </Link>
              ))}
            </p>
          ) : null}
          {entry.body ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-accent">Read more</summary>
              <div className="mt-2 border-t border-line pt-3">
                <ArticleBody body={entry.body} />
              </div>
            </details>
          ) : null}
        </li>
      ))}
      {entries.length === 0 ? <li className="rounded-lg border border-line bg-white p-6 text-sm text-muted">No entries yet. They appear after the next start.</li> : null}
    </ol>
  );
}

/** A safe ?app= filter value, or undefined. */
export function changelogAppFilter(value: string | undefined): string | undefined {
  return value && /^[a-z0-9-]{1,60}$/.test(value) ? value : undefined;
}
