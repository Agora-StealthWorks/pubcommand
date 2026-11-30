import Link from "next/link";
import type { EmailLogRow } from "./store";
import { EMAIL_LOG_PAGE } from "./store";

/** Friendly names for what sent an email (sendEmail's log.kind). Unknown kinds show as written. */
const KIND_LABELS: Record<string, string> = {
  password_reset: "Password reset",
  invite_organization: "Invite",
  invite_staff: "Staff invite",
  sign_in: "Sign-in link",
  system_email_test: "Test (system email)",
  org_email_test: "Test email",
  website_member: "Website member",
  form_notification: "Form notification",
  form_confirmation: "Form confirmation",
  track_record_report: "Track Record report",
  intel_digest: "Intel digest",
  ispy_digest: "iSpy digest",
  other: "Other",
};

export function emailKindLabel(kind: string): string {
  if (KIND_LABELS[kind]) return KIND_LABELS[kind]!;
  if (kind.startsWith("cub_")) return "CUB email";
  return kind.replace(/_/g, " ");
}

const STATUS: Record<string, { label: string; className: string }> = {
  sent: { label: "Sent", className: "bg-canvas text-ink" },
  delivered: { label: "Delivered", className: "bg-[#ecfdf3] text-[#067647]" },
  delayed: { label: "Delayed", className: "bg-[#fffaeb] text-[#b54708]" },
  bounced: { label: "Bounced", className: "bg-[#fef3f2] text-[#b42318]" },
  complained: { label: "Marked as spam", className: "bg-[#fef3f2] text-[#b42318]" },
  failed: { label: "Failed", className: "bg-[#fef3f2] text-[#b42318]" },
  logged: { label: "Not sent", className: "bg-[#fffaeb] text-[#b54708]" },
};

function when(date: Date): string {
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

/**
 * The email log table (Admin → Emails → Sent log and Settings → Email → Sent emails): when, who,
 * subject, type, status, opens and clicks. Opens and clicks show "—" when they can't be known:
 * the webhook isn't set up, or the email went through the organization's own Resend account.
 */
export function EmailLogTable({
  rows,
  tracking,
  olderHref,
  showOrganization,
  organizationNames,
}: {
  rows: EmailLogRow[];
  /** The Resend webhook is set up, so opens and clicks are reported. */
  tracking: boolean;
  /** Link to the next (older) page, when there may be one. */
  olderHref: (before: string) => string;
  /** Console: add an Organization column (PubCommand for its own emails). */
  showOrganization?: boolean;
  organizationNames?: Map<string, string>;
}) {
  if (!rows.length) return <p className="rounded-lg border border-line bg-white p-6 text-sm text-muted">No emails yet.</p>;
  const last = rows[rows.length - 1]!;
  const metric = (row: EmailLogRow, value: number, title: string) =>
    !tracking || row.viaOrgKey || row.status === "logged" || row.status === "failed" ? (
      <span className="text-muted" title={row.viaOrgKey ? "Sent through your own Resend account: see opens and clicks there." : "Not tracked"}>
        —
      </span>
    ) : (
      <span title={title}>{value}</span>
    );
  return (
    <div className="min-w-0">
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line bg-canvas text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Sent</th>
              <th className="px-3 py-2 font-medium">To</th>
              <th className="px-3 py-2 font-medium">Subject</th>
              {showOrganization ? <th className="px-3 py-2 font-medium">Organization</th> : null}
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Opens</th>
              <th className="px-3 py-2 text-right font-medium">Clicks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const status = STATUS[row.status] ?? { label: row.status, className: "bg-canvas text-ink" };
              return (
                <tr key={row.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{when(row.createdAt)}</td>
                  <td className="max-w-[14rem] px-3 py-2">
                    <span className="pc-break">{row.recipients.slice(0, 3).join(", ")}</span>
                    {row.recipients.length > 3 ? <span className="text-muted"> +{row.recipients.length - 3} more</span> : null}
                  </td>
                  <td className="max-w-[18rem] px-3 py-2">
                    <span className="pc-break">{row.subject}</span>
                    {row.error ? <span className="block text-xs text-[#b42318]">{row.error}</span> : null}
                  </td>
                  {showOrganization ? (
                    <td className="px-3 py-2">{row.organizationId ? (organizationNames?.get(row.organizationId) ?? "Organization") : "PubCommand"}</td>
                  ) : null}
                  <td className="whitespace-nowrap px-3 py-2">{emailKindLabel(row.kind)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}>{status.label}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{metric(row, row.openCount, row.firstOpenedAt ? `First opened ${when(row.firstOpenedAt)}` : "Not opened yet")}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {metric(row, row.clickCount, row.lastClickedUrl ? `Last clicked: ${row.lastClickedUrl}` : "No clicks yet")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === EMAIL_LOG_PAGE ? (
        <div className="mt-3">
          <Link href={olderHref(last.createdAt.toISOString())} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-medium hover:bg-canvas">
            Older emails
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** Reads ?before= (an ISO date from the Older link); null when missing or not a date. */
export function parseBefore(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
