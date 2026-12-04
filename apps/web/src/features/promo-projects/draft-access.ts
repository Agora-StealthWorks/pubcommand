import { can } from "@pubcommand/core";

/**
 * Who reads a promo project's draft copy (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools"):
 * the project owner, the people on it (copywriters, editors, people it is shared with), holders of
 * `editorial.drafts.view_all` (View promo drafts) and platform admins (their subject in an organization, and the
 * console, carry every permission). Once the project has reached a stage that opens the copy (`copy_opened_at` is
 * stamped then and stays), everyone who can read the Calendar does. AI agents never hold `editorial.drafts.view_all`
 * (AGENT_NEVER_PERMISSIONS), so an agent reads drafts only for a person who is on the project.
 *
 * Every reader applies this: the project page, the draft page, the file download route, the agent tools and the
 * console's project page.
 */

export const VIEW_ALL_DRAFTS = "editorial.drafts.view_all";

export type DraftAccessProject = { ownerId: string | null; copyOpenedAt: Date | null; people: readonly { userId: string }[] };

export type DraftAccessReason = "owner" | "on_project" | "view_all" | "opened" | null;

/** Why this person may read the drafts, or null when they may not. */
export function draftAccess(input: { userId: string | null; viewAll: boolean; project: DraftAccessProject }): DraftAccessReason {
  const { userId, project } = input;
  if (userId && project.ownerId === userId) return "owner";
  if (userId && project.people.some((p) => p.userId === userId)) return "on_project";
  if (input.viewAll) return "view_all";
  if (project.copyOpenedAt) return "opened";
  return null;
}

export const canSeeDrafts = (input: Parameters<typeof draftAccess>[0]) => draftAccess(input) !== null;

/** Whether the subject holds View promo drafts in this scope (platform admins' subjects hold every permission). */
export function holdsViewAll(subject: Parameters<typeof can>[0], scope: Parameters<typeof can>[2]): boolean {
  return can(subject, VIEW_ALL_DRAFTS, scope);
}

/** The line a teammate sees in place of the drafts. */
export function lockedLine(opensAt: string | null): string {
  return opensAt ? `Copy opens to the team at ${opensAt}.` : "Copy is open to the project's owner and the people on it.";
}
