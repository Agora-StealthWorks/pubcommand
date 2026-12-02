import { bulkInviteSummary, parseBulkInvites, type BulkInviteEntry, type BulkInviteOutcome } from "@pubcommand/core";
import { createInviteLink } from "@/lib/auth";
import { deliverMagicLink, magicLinkUrl } from "@/lib/mail";
import { loadSystemEmailOverrides } from "@/features/system-emails/store";
import { currentRequest } from "@/lib/request";

/**
 * Bulk invites, shared by organization Settings → Users, the console organization page, the
 * console Users page and console Staff. Each surface passes how to add one person; this parses
 * the pasted list, adds people one at a time (one bad line never stops the rest), emails each
 * new invite its own 7-day link, and builds the page notice.
 */

export type InviteOne = (entry: BulkInviteEntry) => Promise<
  | { kind: "invite"; userId: string; email: string }
  | { kind: "updated"; email: string }
  | { kind: "skipped"; email: string; reason: string }
>;

/** The pasted list: the "emails" textarea, or a single "email" field from older forms. */
export function bulkInviteText(formData: FormData): string {
  return String(formData.get("emails") ?? formData.get("email") ?? "");
}

export async function runBulkInvites(input: {
  text: string;
  addOne: InviteOne;
  organizationName?: string | null;
  organizationId?: string | null;
}): Promise<{ notice: string; error: string | null; invited: number }> {
  const parse = parseBulkInvites(input.text);
  const outcomes: BulkInviteOutcome[] = [];
  const overrides = parse.entries.length ? await loadSystemEmailOverrides() : null;
  const origin = parse.entries.length ? (await currentRequest()).origin : "";
  for (const entry of parse.entries) {
    let added: Awaited<ReturnType<InviteOne>>;
    try {
      added = await input.addOne(entry);
    } catch (error) {
      outcomes.push({ email: entry.email, result: "skipped", reason: error instanceof Error && error.message ? error.message.replace(/\.$/, "") : "Could not add" });
      continue;
    }
    if (added.kind !== "invite") {
      outcomes.push(added.kind === "updated" ? { email: added.email, result: "updated" } : { email: added.email, result: "skipped", reason: added.reason });
      continue;
    }
    let emailed: "sent" | "failed" | "skipped" = "failed";
    try {
      const link = await createInviteLink(added.userId);
      const delivered = await deliverMagicLink({
        to: added.email,
        url: magicLinkUrl(origin, link.token),
        kind: "invite",
        organizationName: input.organizationName ?? null,
        organizationId: input.organizationId ?? null,
        overrides,
      });
      emailed = delivered === "sent" ? "sent" : delivered === "logged" ? "skipped" : "failed";
    } catch {
      emailed = "failed";
    }
    outcomes.push({ email: added.email, result: "invited", emailed });
  }
  const summary = bulkInviteSummary(outcomes, parse);
  return { ...summary, invited: outcomes.filter((row) => row.result === "invited").length };
}

/** The redirect query for a bulk result: notice and error can both be shown. */
export function bulkInviteQuery(result: { notice: string; error: string | null }): string {
  const query = new URLSearchParams();
  if (result.notice) query.set("notice", result.notice);
  if (result.error) query.set("error", result.error);
  return query.toString();
}
