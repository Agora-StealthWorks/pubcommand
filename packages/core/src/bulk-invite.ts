/**
 * Inviting several people at once. Admins paste a list: one person per line, or several emails
 * on a line separated by commas, semicolons, tabs or spaces. A line may also name a role
 * ("pat@example.com, Admin"); that role applies to every email on the line, and lines without
 * one get the role picked in the form. "Pat Lee <pat@example.com>" (copied from a mail app)
 * works too. Pure: the callers resolve roles and send the invites.
 */

export const BULK_INVITE_MAX = 50;

export type BulkInviteEntry = { email: string; role: string | null };

export type BulkInviteParse = {
  entries: BulkInviteEntry[];
  /** Text that looked like an email but is not a valid address. */
  invalid: string[];
  /** Emails that appeared more than once (the first one is kept). */
  duplicates: string[];
  /** More than BULK_INVITE_MAX people: only the first BULK_INVITE_MAX are kept. */
  truncated: number;
};

const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

function emailIn(token: string): string | null {
  const bracketed = token.match(/<([^<>]+)>/);
  const candidate = (bracketed ? bracketed[1]! : token).trim().replace(/^mailto:/i, "").toLowerCase();
  return candidate;
}

export function parseBulkInvites(text: string, max = BULK_INVITE_MAX): BulkInviteParse {
  const entries: BulkInviteEntry[] = [];
  const invalid: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  let truncated = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const tokens = rawLine.split(/[,;\t]/).map((token) => token.trim()).filter(Boolean);
    const emails: string[] = [];
    const words: string[] = [];
    for (const token of tokens) {
      if (token.includes("@")) {
        // "a@x.com b@y.com" on one line (spaces) is several emails, unless it is "Name <email>".
        const parts = token.includes("<") ? [token] : token.split(/\s+/);
        for (const part of parts) {
          if (!part.includes("@")) continue;
          const email = emailIn(part);
          if (email && EMAIL.test(email)) emails.push(email);
          else invalid.push(part);
        }
      } else {
        words.push(token);
      }
    }
    const role = words.length ? words.join(" ") : null;
    for (const email of emails) {
      if (seen.has(email)) {
        if (!duplicates.includes(email)) duplicates.push(email);
        continue;
      }
      seen.add(email);
      if (entries.length >= max) {
        truncated += 1;
        continue;
      }
      entries.push({ email, role });
    }
  }
  return { entries, invalid, duplicates, truncated };
}

function roleKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The role a line names, matched to the choices by id, name or slug, ignoring case, spaces,
 * dashes and underscores ("super admin" = "SUPER_ADMIN"). Null when nothing matches.
 */
export function matchInviteRole<T extends { id: string; name: string; slug?: string | null }>(wanted: string, roles: readonly T[]): T | null {
  const key = roleKey(wanted);
  if (!key) return null;
  return roles.find((role) => role.id === wanted || roleKey(role.name) === key || (role.slug ? roleKey(role.slug) === key : false)) ?? null;
}

export type BulkInviteOutcome =
  | { email: string; result: "invited"; emailed: "sent" | "failed" | "skipped" }
  | { email: string; result: "updated" }
  | { email: string; result: "skipped"; reason: string };

function list(emails: string[], limit = 5): string {
  return emails.length <= limit ? emails.join(", ") : `${emails.slice(0, limit).join(", ")} and ${emails.length - limit} more`;
}

/** One plain sentence (or a few) summing up a bulk invite, for the page notice. */
export function bulkInviteSummary(outcomes: readonly BulkInviteOutcome[], parse: Pick<BulkInviteParse, "invalid" | "duplicates" | "truncated">): { notice: string; error: string | null } {
  const invited = outcomes.filter((row) => row.result === "invited");
  const updated = outcomes.filter((row) => row.result === "updated");
  const skipped = outcomes.filter((row): row is Extract<BulkInviteOutcome, { result: "skipped" }> => row.result === "skipped");
  const mailFailed = invited.filter((row) => row.emailed === "failed").map((row) => row.email);
  const parts: string[] = [];
  if (invited.length) parts.push(`Invited ${invited.length} ${invited.length === 1 ? "person" : "people"}${invited.length <= 5 ? ` (${list(invited.map((row) => row.email))})` : ""}.`);
  if (updated.length) parts.push(`Updated ${updated.length} existing ${updated.length === 1 ? "member" : "members"} (${list(updated.map((row) => row.email))}).`);
  if (mailFailed.length) parts.push(`The invite email could not be sent to ${list(mailFailed)}.`);
  const problems: string[] = [];
  const byReason = new Map<string, string[]>();
  for (const row of skipped) byReason.set(row.reason, [...(byReason.get(row.reason) ?? []), row.email]);
  for (const [reason, emails] of byReason) problems.push(`${reason}: ${list(emails)}.`);
  if (parse.invalid.length) problems.push(`Not a valid email: ${list(parse.invalid)}.`);
  if (parse.truncated) problems.push(`Only the first ${BULK_INVITE_MAX} were invited; ${parse.truncated} more were left out. Send them in another batch.`);
  if (!parts.length && !problems.length) return { notice: "", error: "Enter at least one email address." };
  return { notice: parts.join(" "), error: problems.length ? `Not invited. ${problems.join(" ")}` : null };
}
