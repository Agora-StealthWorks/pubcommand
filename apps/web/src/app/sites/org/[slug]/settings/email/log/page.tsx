import { can } from "@pubcommand/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, PageHeader } from "@/components/ui";
import { EmailLogTable, parseBefore } from "@/features/email-log/log-table";
import { emailTrackingConfigured, listOrgEmails } from "@/features/email-log/store";
import { getOrgContext } from "@/lib/org";

export const metadata = { title: "Sent emails" };

/** Settings → Email → Sent emails: this organization's emails, with opens and clicks. */
export default async function OrgEmailLogPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; before?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!can(ctx.subject, "settings.manage", { organizationId: ctx.resolved.id, brandId: null })) return <Denied />;
  const search = (query.q ?? "").slice(0, 200);
  const rows = await listOrgEmails(ctx.resolved.id, { search, before: parseBefore(query.before) });

  return (
    <div className="min-w-0">
      <PageHeader
        title="Sent emails"
        description="Emails sent for your organization: invites, website member emails, form notifications and reports. See who each went to, and whether it was delivered, opened and clicked."
        actions={
          <Link href="/settings/email" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-medium hover:bg-canvas">
            Email settings
          </Link>
        }
      />
      <form method="get" action="/settings/email/log" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm font-medium">
          Search
          <input name="q" defaultValue={search} placeholder="Subject or full email address" className="mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-base sm:text-sm" />
        </label>
        <button type="submit" className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-white">
          Search
        </button>
      </form>
      <EmailLogTable
        rows={rows}
        tracking={emailTrackingConfigured()}
        olderHref={(before) => `/settings/email/log?${new URLSearchParams({ ...(search ? { q: search } : {}), before }).toString()}`}
      />
      <p className="mt-3 text-xs text-muted">
        Opens are approximate: some mail apps open every email automatically, and some block the tracking image. Emails sent through your own Resend account show their opens and clicks in Resend.
      </p>
    </div>
  );
}
