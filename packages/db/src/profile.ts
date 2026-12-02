import {
  avatarProblem,
  cleanDisplayName,
  cleanPosition,
  cleanProfileSocials,
  primaryOrganizationFor,
  readProfileSocials,
  sniffAvatar,
  type ProfileSocials,
} from "@pubcommand/core";
import { Prisma } from "@prisma/client";
import { appendOrgAudit } from "./access";
import { rawPrisma } from "./client";
import { appendPlatformAudit } from "./platform";

/**
 * A person's own profile ("Your settings" on app.<root>/account): name, position, primary
 * organization, social links and profile picture. Every change is audited on the platform log
 * (and the primary organization's log) with the names of the fields that changed, never their values.
 */

export type OwnProfile = {
  id: string;
  email: string;
  name: string | null;
  position: string | null;
  primaryOrganizationId: string | null;
  socials: ProfileSocials;
  hasPassword: boolean;
  /** Updated time of the picture (for the image URL), or null when there is none. */
  avatarVersion: number | null;
  organizations: { id: string; name: string; slug: string; role: string }[];
};

async function memberOrganizations(userId: string) {
  const rows = await rawPrisma().membership.findMany({
    where: { userId, status: "ACTIVE", organization: { deletedAt: null } },
    select: { role: { select: { name: true } }, organization: { select: { id: true, name: true, slug: true } } },
    orderBy: { organization: { name: "asc" } },
  });
  return rows.map((row) => ({ ...row.organization, role: row.role.name }));
}

export async function loadOwnProfile(userId: string): Promise<OwnProfile | null> {
  const [user, organizations] = await Promise.all([
    rawPrisma().user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        position: true,
        primaryOrganizationId: true,
        socials: true,
        passwordHash: true,
        deletedAt: true,
        avatar: { select: { updatedAt: true } },
      },
    }),
    memberOrganizations(userId),
  ]);
  if (!user || user.deletedAt) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    position: user.position,
    // A membership that ended no longer counts as primary.
    primaryOrganizationId: primaryOrganizationFor(user.primaryOrganizationId, organizations.map((org) => org.id)),
    socials: readProfileSocials(user.socials),
    hasPassword: Boolean(user.passwordHash),
    avatarVersion: user.avatar ? user.avatar.updatedAt.getTime() : null,
    organizations,
  };
}

/** Where to log a profile change inside an organization: the primary one if still a member, else none. */
async function auditOrganization(userId: string, primary: string | null): Promise<string | null> {
  if (!primary) return null;
  const organizations = await memberOrganizations(userId);
  return primaryOrganizationFor(primary, organizations.map((org) => org.id));
}

async function audit(userId: string, organizationId: string | null, action: string, metadata: Record<string, string | number | boolean | string[]>) {
  await appendPlatformAudit({ actorId: userId, action, targetType: "user", targetId: userId, metadata: { ...metadata, ...(organizationId ? { organizationId } : {}) } });
  if (organizationId) await appendOrgAudit(organizationId, { actorId: userId, action, targetType: "user", targetId: userId, metadata });
}

/** Saves name, position, primary organization and social links. Returns the fields that changed. Throws a plain message on bad input. */
export async function updateOwnProfile(input: {
  userId: string;
  name: string;
  position: string;
  primaryOrganizationId: string;
  socials: Partial<Record<string, unknown>>;
}): Promise<string[]> {
  const name = cleanDisplayName(input.name);
  if (name.error) throw new Error(name.error);
  const position = cleanPosition(input.position);
  if (position.error) throw new Error(position.error);
  const socials = cleanProfileSocials(input.socials);
  if (socials.error) throw new Error(socials.error);
  const organizations = await memberOrganizations(input.userId);
  const chosen = input.primaryOrganizationId.trim() || null;
  const primary = primaryOrganizationFor(chosen, organizations.map((org) => org.id));
  if (chosen && !primary) throw new Error("Pick one of your organizations.");

  const before = await rawPrisma().user.findUnique({
    where: { id: input.userId },
    select: { name: true, position: true, primaryOrganizationId: true, socials: true, deletedAt: true },
  });
  if (!before || before.deletedAt) throw new Error("Unknown account.");
  const beforeSocials = readProfileSocials(before.socials);
  const changed: string[] = [];
  if ((before.name ?? null) !== name.name) changed.push("name");
  if ((before.position ?? null) !== position.position) changed.push("position");
  if ((before.primaryOrganizationId ?? null) !== primary) changed.push("primaryOrganization");
  const socialKeys = new Set([...Object.keys(beforeSocials), ...Object.keys(socials.socials)]) as Set<keyof ProfileSocials>;
  for (const key of socialKeys) if (beforeSocials[key] !== socials.socials[key]) changed.push(`socials.${key}`);
  if (changed.length === 0) return [];

  const hasSocials = Object.keys(socials.socials).length > 0;
  await rawPrisma().user.update({
    where: { id: input.userId },
    data: {
      name: name.name,
      position: position.position,
      primaryOrganizationId: primary,
      socials: hasSocials ? (socials.socials as Prisma.InputJsonObject) : Prisma.DbNull,
    },
  });
  await audit(input.userId, primary, "account.profile.updated", { fields: changed });
  return changed;
}

/** Your settings → Appearance: light or dark theme, the same on every PubCommand host. Returns false when unchanged. */
export async function setOwnTheme(input: { userId: string; theme: "light" | "dark" }): Promise<boolean> {
  const user = await rawPrisma().user.findUnique({ where: { id: input.userId }, select: { deletedAt: true, theme: true, primaryOrganizationId: true } });
  if (!user || user.deletedAt) throw new Error("Unknown account.");
  const next = input.theme === "dark" ? "dark" : null;
  if ((user.theme ?? null) === next) return false;
  await rawPrisma().user.update({ where: { id: input.userId }, data: { theme: next }, select: { id: true } });
  await audit(input.userId, await auditOrganization(input.userId, user.primaryOrganizationId), "account.theme.updated", { theme: input.theme });
  return true;
}

/** Replaces the profile picture. The browser has already cropped it square; the bytes are checked again here. */
export async function setOwnAvatar(input: { userId: string; bytes: Uint8Array }): Promise<void> {
  const problem = avatarProblem(input.bytes);
  if (problem) throw new Error(problem);
  const mime = sniffAvatar(input.bytes)!;
  const user = await rawPrisma().user.findUnique({ where: { id: input.userId }, select: { deletedAt: true, primaryOrganizationId: true } });
  if (!user || user.deletedAt) throw new Error("Unknown account.");
  const data = Buffer.from(input.bytes);
  await rawPrisma().userAvatar.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, mime, data },
    update: { mime, data },
  });
  await audit(input.userId, await auditOrganization(input.userId, user.primaryOrganizationId), "account.avatar.uploaded", { mime, bytes: input.bytes.length });
}

export async function removeOwnAvatar(userId: string): Promise<boolean> {
  const removed = await rawPrisma().userAvatar.deleteMany({ where: { userId } });
  if (removed.count === 0) return false;
  const user = await rawPrisma().user.findUnique({ where: { id: userId }, select: { primaryOrganizationId: true } });
  await audit(userId, await auditOrganization(userId, user?.primaryOrganizationId ?? null), "account.avatar.removed", {});
  return true;
}

/** The picture for /api/avatar/<userId>. Null for none, or for a deleted account. */
export async function readAvatar(userId: string): Promise<{ mime: string; data: Uint8Array; updatedAt: Date } | null> {
  const row = await rawPrisma().userAvatar.findUnique({
    where: { userId },
    select: { mime: true, data: true, updatedAt: true, user: { select: { deletedAt: true } } },
  });
  if (!row || row.user.deletedAt) return null;
  return { mime: row.mime, data: row.data, updatedAt: row.updatedAt };
}

/** Name and picture version for the top bar's user menu. */
export async function loadUserBadge(userId: string): Promise<{ name: string | null; email: string; avatarVersion: number | null; theme: "light" | "dark" } | null> {
  const user = await rawPrisma().user.findUnique({ where: { id: userId }, select: { name: true, email: true, theme: true, avatar: { select: { updatedAt: true } } } });
  if (!user) return null;
  return { name: user.name, email: user.email, avatarVersion: user.avatar ? user.avatar.updatedAt.getTime() : null, theme: user.theme === "dark" ? "dark" : "light" };
}
