import "@/features/brain/brain.css";
import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { listChangelog } from "@/features/changelog/load";
import { ArticleBody, appName } from "@/features/platform-support/view";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Changelog" };

function longDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

/** Console → Platform Settings → Changelog: what changed in PubCommand, newest first. Simple summary; "Read more" opens the technical detail. */
export default async function ChangelogPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff) return <Denied />;
  const app = query.app && /^[a-z0-9-]{1,60}$/.test(query.app) ? query.app : undefined;
  const entries = await listChangelog({ app });
  return (
    <div>
      <PageHeader
        title="Changelog"
        description="What changed in PubCommand, newest first. Written in the repository with every change (docs/changelog) and synced on every start and every night. AI agents read it with changelog_list."
      />
      {app ? (
        <p className="mb-4 text-sm">
          Showing changes to <b>{appName(app)}</b>. <Link href="/changelog" className="font-semibold text-accent">Show everything</Link>
        </p>
      ) : null}
      <ol className="space-y-3">
        {entries.map((entry) => (
          <li key={entry.slug} className="rounded-lg border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{longDate(entry.date)}</p>
            <h2 className="mt-1 text-base font-semibold">{entry.title}</h2>
            <p className="mt-1 text-sm">{entry.summary}</p>
            {entry.apps.length ? (
              <p className="mt-2 flex flex-wrap gap-1.5">
                {entry.apps.map((id) => (
                  <Link key={id} href={`/changelog?app=${encodeURIComponent(id)}`} className="rounded-full bg-canvas px-2 py-0.5 text-xs text-muted hover:text-ink">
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
    </div>
  );
}
