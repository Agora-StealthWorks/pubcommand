import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { rawPrisma } from "@pubcommand/db";
import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { EmailLogTable, parseBefore } from "@/features/email-log/log-table";
import { emailTrackingConfigured, listAllEmails } from "@/features/email-log/store";
import { readSession, readStaff } from "@/lib/auth";

export const metadata = { title: "Sent emails" };

/** Admin → Emails → Sent log: every email PubCommand sent (its own and organizations'), with opens and clicks. */
export default async function EmailLogPage({ searchParams }: { searchParams: Promise<{ q?: string; scope?: string; before?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageSystemEmails)) return <Denied title="Only super admins can see the email log" />;
  const scope = query.scope === "platform" ? "platform" : "all";
  const search = (query.q ?? "").slice(0, 200);
  const rows = await listAllEmails({ scope, search, before: parseBefore(query.before) });
  const orgIds = [...new Set(rows.map((row) => row.organizationId).filter((id): id is string => Boolean(id)))];
  const orgs = orgIds.length ? await rawPrisma().organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : [];
  const href = (params: Record<string, string>) => {
    const next = new URLSearchParams({ ...(search ? { q: search } : {}), ...(scope === "platform" ? { scope } : {}), ...params });
    return `/emails/log${next.size ? `?${next.toString()}` : ""}`;
  };

  return (
    <div className="min-w-0">
      <PageHeader
        title="Sent emails"
        description="Every email PubCommand sends: who it went to, the subject, and whether it was delivered, opened and clicked."
        actions={
          <Link href="/emails" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-medium hover:bg-canvas">
            Edit system emails
          </Link>
        }
      />
      {!emailTrackingConfigured() ? (
        <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          Opens and clicks are not tracked yet. Add the Resend webhook and RESEND_WEBHOOK_SECRET (see Support → Emails) to see them.
        </p>
      ) : null}
      <form method="get" action="/emails/log" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm font-medium">
          Search
          <input name="q" defaultValue={search} placeholder="Subject or full email address" className="mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-base sm:text-sm" />
        </label>
        <label className="text-sm font-medium">
          Show
          <select name="scope" defaultValue={scope} className="mt-1 block min-h-11 rounded-md border border-line bg-white px-3 text-base sm:text-sm">
            <option value="all">All emails</option>
            <option value="platform">PubCommand&apos;s own</option>
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-white">
          Search
        </button>
      </form>
      <EmailLogTable
        rows={rows}
        tracking={emailTrackingConfigured()}
        showOrganization
        organizationNames={new Map(orgs.map((org) => [org.id, org.name]))}
        olderHref={(before) => href({ before })}
      />
      <p className="mt-3 text-xs text-muted">Opens are approximate: some mail apps (Apple Mail, for one) open every email automatically, and some block the tracking image.</p>
    </div>
  );
}
