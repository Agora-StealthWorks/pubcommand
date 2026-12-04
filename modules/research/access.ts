/**
 * Who can do what with a research project. Projects are private to their owner;
 * workspace admins see and manage all of them; anyone else needs a share.
 *
 * Links (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools"): a project can be linked to a Big Idea
 * (copy_ideas) and/or a promo project. While it is linked to an idea and to no live promo project it is
 * owner-only: only the idea's owner (and a platform super admin) sees it; admins, shares, the public link and the
 * Brain are all off. Once it is linked to a live promo project, anyone who can open that project may view it.
 */

export type ShareLevel = "view" | "edit";
export type ProjectAccess = "none" | "view" | "edit" | "owner" | "admin";

export const SHARE_LEVELS: readonly ShareLevel[] = ["view", "edit"];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.length <= 254;
}

/** A project's links: the idea it is for (and that idea's owner) and whether it is linked to a live promo project. */
export type LinkState = { ideaId: string | null; ideaOwnerId: string | null; projectLive: boolean };

/** Linked to a Big Idea and to no live promo project yet: only the idea's owner sees it. */
export function isOwnerOnly(link: Pick<LinkState, "ideaId" | "projectLive"> | null | undefined): boolean {
  return Boolean(link?.ideaId) && !link?.projectLive;
}

/**
 * Resolve one viewer's access. `canWrite` is the viewer's research.write
 * permission: without it, an edit share or ownership is read-only.
 * `canOpenProject`: the viewer may open promo projects (Calendar) in this brand.
 */
export function projectAccess(input: {
  ownerId: string;
  viewerId: string;
  viewerEmail: string;
  isAdmin: boolean;
  canWrite: boolean;
  shares: readonly { email: string; permission: string }[];
  link?: LinkState | null;
  isSuperAdmin?: boolean;
  canOpenProject?: boolean;
}): ProjectAccess {
  const readOnly = (level: ProjectAccess): ProjectAccess => (input.canWrite ? level : "view");
  if (isOwnerOnly(input.link)) {
    // Owner-only: the admins' override, shares and project viewers do not apply.
    const ideaOwner = input.link!.ideaOwnerId ?? input.ownerId;
    if (input.viewerId === ideaOwner) return input.viewerId === input.ownerId ? readOnly("owner") : "view";
    return input.isSuperAdmin ? "view" : "none";
  }
  if (input.ownerId === input.viewerId) return readOnly("owner");
  if (input.isAdmin) return readOnly("admin");
  const email = normalizeEmail(input.viewerEmail);
  const share = input.shares.find((row) => normalizeEmail(row.email) === email);
  if (share) return share.permission === "edit" ? readOnly("edit") : "view";
  if (input.link?.projectLive && input.canOpenProject) return "view";
  // The super admin bypass is for owner-only research only (above); otherwise they get what their role gives.
  return "none";
}

export const canView = (access: ProjectAccess) => access !== "none";
export const canEdit = (access: ProjectAccess) => access === "edit" || access === "owner" || access === "admin";
/** Shares, the public link, the Brain toggle, rename and delete. */
export const canManage = (access: ProjectAccess) => access === "owner" || access === "admin";

/** A public link token: 32 url-safe characters (192 bits). */
export function isPublicToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(token);
}
