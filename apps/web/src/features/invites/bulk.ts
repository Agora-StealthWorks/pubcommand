import { bulkInviteSummary, parseBulkInvites, type BulkInviteEntry, type BulkInviteOutcome } from "@pubcommand/core";
import { createInviteLink } from "@/lib/auth";
import { deliverMagicLink, exposeMagicLinkOnPage, magicLinkUrl, type MagicLinkDelivery } from "@/lib/mail";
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

/** Resend allows about two emails a second: space the sends and retry a failed one once. */
const SEND_GAP_MS = 600;
const RETRY_AFTER_MS = 1500;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runBulkInvites(input: {
  text: string;
  addOne: InviteOne;
  organizationName?: string | null;
  organizationId?: string | null;
}): Promise<{ notice: string; error: string | null; invited: number }> {
  const parse = parseBulkInvites(input.text);
  const outcomes: BulkInviteOutcome[] = [];
  const devLinks: string[] = [];
  let sentBefore = false;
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
      const url = magicLinkUrl(origin, link.token);
      if (exposeMagicLinkOnPage()) devLinks.push(url);
      const send = () =>
        deliverMagicLink({ to: added.email, url, kind: "invite", organizationName: input.organizationName ?? null, organizationId: input.organizationId ?? null, overrides });
      if (sentBefore) await pause(SEND_GAP_MS);
      sentBefore = true;
      let delivered: MagicLinkDelivery = await send();
      if (delivered === "failed") {
        await pause(RETRY_AFTER_MS);
        delivered = await send();
      }
      emailed = delivered === "sent" ? "sent" : delivered === "logged" ? "skipped" : "failed";
    } catch {
      emailed = "failed";
    }
    outcomes.push({ email: added.email, result: "invited", emailed });
  }
  const summary = bulkInviteSummary(outcomes, parse);
  // Local testing without email: show the link on the page, as single invites always did.
  if (devLinks.length === 1) summary.notice += ` Magic link: ${devLinks[0]}`;
  if (outcomes.some((row) => row.result === "invited" && row.emailed === "failed")) {
    summary.notice += " Invite them again to resend.";
  }
  return { ...summary, invited: outcomes.filter((row) => row.result === "invited").length };
}

/** The redirect query for a bulk result: notice and error can both be shown. */
export function bulkInviteQuery(result: { notice: string; error: string | null }): string {
  const query = new URLSearchParams();
  if (result.notice) query.set("notice", result.notice);
  if (result.error) query.set("error", result.error);
  return query.toString();
}
