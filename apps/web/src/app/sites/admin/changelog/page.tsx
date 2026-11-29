import "@/features/brain/brain.css";
import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { listChangelog } from "@/features/changelog/load";
import { appName } from "@/features/platform-support/view";
import { ChangelogList, changelogAppFilter } from "@/features/changelog/list";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Changelog" };

/** Console → Platform Settings → Changelog: what changed in PubCommand, newest first. Simple summary; "Read more" opens the technical detail. */
export default async function ChangelogPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff) return <Denied />;
  const app = changelogAppFilter(query.app);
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
      <ChangelogList entries={entries} basePath="/changelog" />
    </div>
  );
}
