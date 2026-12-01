/**
 * A guru's role on a publication (ispy_guru_publications.role): two levels only.
 *
 * - editor: writes it (the lead editor, a co-editor). Publication Setup's "lead" and "co-editor" map here.
 * - contributor: appears in it (a contributor, an analyst, a guest, or a byline found in its mail).
 *
 * The database holds only these two values (a CHECK constraint). `source` says who set the link: "auto" (an import,
 * mailing lists, Publication Setup, the publications.auto-map job) or "staff" (a person). Jobs never change a staff
 * link. See docs/DATA-MODEL.md.
 */

export const GURU_ROLES = ["editor", "contributor"] as const;
export type GuruRole = (typeof GURU_ROLES)[number];

export const GURU_ROLE_LABELS: Record<GuruRole, string> = { editor: "Editor", contributor: "Contributor" };

export const isGuruRole = (value: unknown): value is GuruRole => value === "editor" || value === "contributor";

/** Any role text → editor or contributor: lead, co-editor, editor, editor-in-chief… are editors; anything else contributes. */
export function normalizeGuruRole(value: string | null | undefined): GuruRole {
  const v = (value ?? "").toLowerCase();
  return /(lead|editor|chief)/.test(v) ? "editor" : "contributor";
}

/** "Editor" / "Contributor" (any stored text is normalized first). */
export const guruRoleLabel = (value: string | null | undefined): string => GURU_ROLE_LABELS[normalizeGuruRole(value)];

/**
 * A guru who is only ever a contributor (support staff seen in emails): it has links and none of them is an editor
 * link. Such a guru gets no profile focus, no bio and no Brain note; it is listed by name on its publications. A
 * guru with no links at all is not contributor-only (it may be an editor not mapped yet).
 */
export function isContributorOnly(roles: readonly (string | null | undefined)[]): boolean {
  return roles.length > 0 && roles.every((r) => normalizeGuruRole(r) !== "editor");
}

/**
 * Does this guru count as a guru on a profile or in a Brain note? Contributors are support staff used only for email
 * attribution: a contributor-only guru never counts, and neither does a guru whose role on the record's publications
 * is contributor. A guru with no role there (a publisher's own guru, not linked to its publications) counts.
 */
export function countsAsGuru(g: { contributorOnly: boolean; role?: string | null }): boolean {
  return !g.contributorOnly && (!g.role || normalizeGuruRole(g.role) === "editor");
}

/** Editors first, then by name. */
export function editorsFirst<T extends { name: string; role?: string | null }>(rows: readonly T[]): T[] {
  const rank = (r: T) => (r.role && normalizeGuruRole(r.role) === "editor" ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}
