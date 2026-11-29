import "@/features/brain/brain.css";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { listChangelog } from "@/features/changelog/load";
import { ChangelogList, changelogAppFilter } from "@/features/changelog/list";
import { appName } from "@/features/platform-support/view";
import { supportReader } from "../support/guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "What's new in PubCommand" };

/** app.<root>/whats-new: the changelog for every signed-in person (the console's Changelog shows the same entries). */
export default async function WhatsNewPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const query = await searchParams;
  const { home } = await supportReader();
  const app = changelogAppFilter(query.app);
  const entries = await listChangelog({ app });
  return (
    <main data-surface="app" className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a href={home} aria-label="PubCommand home">
          <BrandLogo className="h-8 w-auto" />
        </a>
        <a href={home} className="text-sm font-semibold text-accent">Back to PubCommand</a>
      </div>
      <h1 className="mt-6 text-3xl font-semibold">What&apos;s new</h1>
      <p className="mb-5 mt-1 text-sm text-muted">New and improved in PubCommand, newest first. Open &quot;Read more&quot; for the details.</p>
      {app ? (
        <p className="mb-4 text-sm">
          Showing changes to <b>{appName(app)}</b>. <Link href="/whats-new" className="font-semibold text-accent">Show everything</Link>
        </p>
      ) : null}
      <ChangelogList entries={entries} basePath="/whats-new" />
    </main>
  );
}
