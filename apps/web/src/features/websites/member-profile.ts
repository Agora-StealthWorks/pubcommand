import { buildSiteUrl } from "@pubcommand/core";
import { appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { sitePath } from "../../../../../modules/websites/content";
import type { SiteRow } from "./data";
import { siteBaseUrl } from "./members";
import type { AVATAR_TYPES } from "./member-name";
import {
  AVATAR_MAX_BYTES,
  cleanAvatarColor,
  defaultDisplayName,
  displayNameProblem,
  displayNameRetryAt,
  splitName,
  tidyDisplayName,
} from "./member-name";

/**
 * A website member's public chat profile (Live Rooms reads it through the Website API).
 * One record: the web_members row. Pictures are site assets served by the public media route.
 */

type MemberRow = { id: string; email: string; name: string; displayName: string; avatarAssetId: string | null; avatarColor: string | null; displayNameChangedAt: Date | null };

const PROFILE_SELECT = { id: true, email: true, name: true, displayName: true, avatarAssetId: true, avatarColor: true, displayNameChangedAt: true } as const;

/** The absolute, public address of a site media file: the org host's /w/<site>/media/<id>, which needs no key. */
export async function publicMediaUrl(organizationId: string, site: Pick<SiteRow, "slug">, assetId: string, requestHost: string): Promise<string | null> {
  const organization = await rawPrisma().organization.findUnique({ where: { id: organizationId }, select: { slug: true } });
  if (!organization) return null;
  return buildSiteUrl({ rootDomain: process.env.ROOT_DOMAIN ?? "localhost", requestHost, site: { kind: "org", slug: organization.slug }, pathname: `${sitePath(site.slug)}/media/${assetId}` });
}

/** The members-area account page (display name, picture) on the site's own address. */
export async function siteAccountUrl(organizationId: string, site: Pick<SiteRow, "slug" | "publicUrl">, requestHost: string): Promise<string | null> {
  const organization = await rawPrisma().organization.findUnique({ where: { id: organizationId }, select: { slug: true } });
  if (!organization) return null;
  const orgOrigin = buildSiteUrl({ rootDomain: process.env.ROOT_DOMAIN ?? "localhost", requestHost, site: { kind: "org", slug: organization.slug }, pathname: "/" }).replace(/\/+$/, "");
  return `${await siteBaseUrl(organizationId, site, orgOrigin)}/my/account`;
}

export async function profileJson(organizationId: string, site: Pick<SiteRow, "slug">, member: MemberRow, requestHost: string) {
  const { firstName, lastName } = splitName(member.name);
  return {
    id: member.id,
    firstName,
    lastName,
    name: member.name,
    email: member.email,
    displayName: member.displayName,
    avatarUrl: member.avatarAssetId ? await publicMediaUrl(organizationId, site, member.avatarAssetId, requestHost) : null,
    avatarColor: member.avatarColor,
    displayNameChangedAt: member.displayNameChangedAt?.toISOString() ?? null,
  };
}

export async function readProfileMember(organizationId: string, siteId: string, memberId: string): Promise<MemberRow | null> {
  return tenantDb(organizationId).webMember.findFirst({ where: { id: memberId, siteId }, select: PROFILE_SELECT });
}

/** Site and brand names, which no viewer may use as a display name. */
async function reservedNames(organizationId: string, site: Pick<SiteRow, "name" | "brandId">): Promise<string[]> {
  const brand = await tenantDb(organizationId).brand.findFirst({ where: { id: site.brandId }, select: { name: true } });
  return [site.name, brand?.name ?? ""].filter(Boolean);
}

export type ProfileInput = { displayName?: unknown; firstName?: unknown; lastName?: unknown; avatarColor?: unknown };
export type ProfileResult =
  | { ok: true; member: MemberRow }
  | { ok: false; status: 400 | 404 | 429; error: string; retryAt?: string };

/** Saves the fields given (others are left as they are). `via` goes in the audit entry. */
export async function updateProfile(organizationId: string, site: Pick<SiteRow, "id" | "name" | "brandId">, memberId: string, input: ProfileInput, via: "api" | "account", now = new Date()): Promise<ProfileResult> {
  const member = await readProfileMember(organizationId, site.id, memberId);
  if (!member) return { ok: false, status: 404, error: "not_found" };
  const data: { displayName?: string; displayNameChangedAt?: Date; name?: string; avatarColor?: string | null } = {};

  if (input.displayName !== undefined) {
    if (typeof input.displayName !== "string") return { ok: false, status: 400, error: "display_name_invalid" };
    const next = tidyDisplayName(input.displayName);
    if (next !== member.displayName) {
      // Empty goes back to the default (first name + last initial); that is not a change to wait on.
      if (next) {
        const problem = displayNameProblem(next, await reservedNames(organizationId, site));
        if (problem) return { ok: false, status: 400, error: problem };
        const retryAt = displayNameRetryAt(member.displayNameChangedAt, now);
        if (retryAt) return { ok: false, status: 429, error: "display_name_wait", retryAt: retryAt.toISOString() };
        data.displayNameChangedAt = now;
      }
      data.displayName = next;
    }
  }

  if (input.firstName !== undefined || input.lastName !== undefined) {
    const current = splitName(member.name);
    const first = typeof input.firstName === "string" ? input.firstName.trim() : current.firstName;
    const last = typeof input.lastName === "string" ? input.lastName.trim() : current.lastName;
    if (first.length > 60 || last.length > 60 || /[<>]/.test(first + last)) return { ok: false, status: 400, error: "name_invalid" };
    const name = [first, last].filter(Boolean).join(" ");
    if (name !== member.name) {
      // With no display name, rooms show "First L.", so the name follows the same reserved-word rule.
      const shown = defaultDisplayName(name);
      if (shown && [...shown].length >= 2 && displayNameProblem(shown, await reservedNames(organizationId, site)) === "display_name_reserved") return { ok: false, status: 400, error: "display_name_reserved" };
      data.name = name;
    }
  }

  if (input.avatarColor !== undefined) {
    const color = cleanAvatarColor(input.avatarColor);
    if (color === undefined) return { ok: false, status: 400, error: "color" };
    if (color !== member.avatarColor) data.avatarColor = color;
  }

  if (!Object.keys(data).length) return { ok: true, member };
  await tenantDb(organizationId).webMember.updateMany({ where: { id: member.id, siteId: site.id }, data });
  await appendOrgAudit(organizationId, {
    action: "websites.member.profile_updated",
    targetType: "web_member",
    targetId: member.id,
    metadata: { siteId: site.id, via, fields: Object.keys(data).filter((key) => key !== "displayNameChangedAt") },
  });
  return { ok: true, member: { ...member, ...data } };
}

/** Sniffs the real type from the first bytes (the browser's label is not trusted). */
function sniffImage(bytes: Uint8Array): (typeof AVATAR_TYPES)[number] | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** Type and size problem of an uploaded picture, checked before anything is saved. */
export async function avatarProblem(file: File): Promise<"avatar_type" | "avatar_size" | null> {
  if (file.size > AVATAR_MAX_BYTES) return "avatar_size";
  return sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer())) ? null : "avatar_type";
}

export type AvatarResult = { ok: true; assetId: string } | { ok: false; status: 400 | 404; error: "avatar_type" | "avatar_size" | "not_found" };

/** Stores a new picture (as uploaded: no resizing on the server) and removes the old one. */
export async function setAvatar(organizationId: string, site: Pick<SiteRow, "id">, memberId: string, file: File | null, via: "api" | "account"): Promise<AvatarResult> {
  const member = await readProfileMember(organizationId, site.id, memberId);
  if (!member) return { ok: false, status: 404, error: "not_found" };
  if (!file || typeof file === "string" || !file.size) return { ok: false, status: 400, error: "avatar_type" };
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, status: 400, error: "avatar_size" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false, status: 400, error: "avatar_type" };
  const db = tenantDb(organizationId);
  const ext = mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1];
  const asset = await db.webAsset.create({
    data: { organizationId, siteId: site.id, filename: `member-avatar.${ext}`, mimeType: mime, size: bytes.byteLength, data: Buffer.from(bytes), alt: "Member picture" },
    select: { id: true },
  });
  await db.webMember.updateMany({ where: { id: member.id, siteId: site.id }, data: { avatarAssetId: asset.id } });
  if (member.avatarAssetId) await db.webAsset.deleteMany({ where: { id: member.avatarAssetId, siteId: site.id } });
  await appendOrgAudit(organizationId, { action: "websites.member.avatar_set", targetType: "web_member", targetId: member.id, metadata: { siteId: site.id, via, mime, size: bytes.byteLength } });
  return { ok: true, assetId: asset.id };
}

export async function removeAvatar(organizationId: string, site: Pick<SiteRow, "id">, memberId: string, via: "api" | "account"): Promise<boolean> {
  const member = await readProfileMember(organizationId, site.id, memberId);
  if (!member) return false;
  if (!member.avatarAssetId) return true;
  const db = tenantDb(organizationId);
  await db.webMember.updateMany({ where: { id: member.id, siteId: site.id }, data: { avatarAssetId: null } });
  await db.webAsset.deleteMany({ where: { id: member.avatarAssetId, siteId: site.id } });
  await appendOrgAudit(organizationId, { action: "websites.member.avatar_removed", targetType: "web_member", targetId: member.id, metadata: { siteId: site.id, via } });
  return true;
}
