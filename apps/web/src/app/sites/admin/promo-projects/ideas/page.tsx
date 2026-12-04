import { appendPlatformAudit } from "@pubcommand/db";
import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { consoleProjectStaff, listAllIdeas } from "@/features/promo-projects/console";
import { fmtDayFull } from "../../../../../../../../modules/editorial/dates";

export const metadata = { title: "Big Ideas" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Console → Promo projects → Big Ideas: every organization's big ideas (Copy tools). They are private to their
 * writers in the organization, so only Super Admins see them here, and every view is written to the platform audit
 * log (counts only, never the idea text).
 */
export default async function ConsoleBigIdeasPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const staff = await consoleProjectStaff();
  if (!staff?.superAdmin) return <Denied title="Big Ideas are for Super Admins only." />;
  const query = await searchParams;
  const org = query.org && UUID.test(query.org) ? query.org : undefined;
  const ideas = await listAllIdeas({ org });
  // One row per organization whose ideas were shown (counts only, never the idea text).
  const perOrg = new Map<string, number>();
  for (const i of ideas) perOrg.set(i.organizationId, (perOrg.get(i.organizationId) ?? 0) + 1);
  if (org && !perOrg.size) perOrg.set(org, 0);
  for (const [organizationId, count] of perOrg) {
    await appendPlatformAudit({ actorId: staff.userId, action: "copy_ideas.viewed", targetType: "organization", targetId: organizationId, metadata: { count, filtered: Boolean(org) } });
  }
  return (
    <div className="space-y-4">
      <p className="text-sm">
        <Link href="/promo-projects" className="text-accent hover:underline">
          Promo projects
        </Link>{" "}
        / <span className="text-muted">Big Ideas</span>
      </p>
      <PageHeader title="Big Ideas" description="Every organization's big ideas from Copy tools. Writers keep these private in their organization: this view is for Super Admins and each visit is logged." />
      <ul className="space-y-3">
        {ideas.map((i) => (
          <li key={i.id} className="rounded-lg border border-line bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{i.title}</h2>
              <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-medium text-muted">{i.status}</span>
            </div>
            <p className="text-xs text-muted">
              {i.organization} · {i.brand} · {i.owner} · {fmtDayFull(i.createdAt.toISOString().slice(0, 10))}
            </p>
            {i.body ? <p className="mt-2 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{i.body}</p> : null}
          </li>
        ))}
        {ideas.length === 0 ? <li className="rounded-lg border border-line bg-white p-8 text-center text-sm text-muted">No big ideas yet.</li> : null}
      </ul>
    </div>
  );
}
