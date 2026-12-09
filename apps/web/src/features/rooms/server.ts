import { randomUUID } from "node:crypto";
import { readS3Config, storagePrefix } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { safeZone, utcToZonedLocal, zonedLocalToUtc } from "../../../../../modules/miniblog/time";
import { ROOM_FILE_MAX_BYTES, ROOM_FILE_TYPES, THEME_FIELDS, sniffRoomFile, themeApiBody, themeFromBranding, type ThemeValues } from "../../../../../modules/rooms/rooms";
import { s3Delete, s3Put } from "@/lib/s3";
import { sitePublications } from "@/features/websites/data";
import { calendarStartIso } from "./calendar-sync";
import { RoomsApiError, type RemoteCta, type RemoteCtaFolder, type RemoteRoom, type RemoteStream, type RemoteTheme, type RoomsClient } from "./client";

/**
 * Server helpers for Rooms. Webinar Rooms holds the rooms; PubCommand makes sure a person only
 * ever touches their current brand's rooms, streams and themes (brandRef / ownerRef = brand id).
 */

/** A room of this brand, or a "not found" error (never another brand's room). */
export async function brandRoom(api: RoomsClient, roomId: string, brandId: string): Promise<RemoteRoom> {
  const room = await api.getRoom(roomId);
  if (room.brandRef !== brandId) throw new RoomsApiError(404, "not_found", "That room is not in this brand.");
  return room;
}

/**
 * A room's CTAs and CTA folders. A Webinar Rooms build from before CTA folders has no such list
 * (404): then the room's own CTAs and no folders, so the pages keep working until it updates.
 */
export async function roomCtas(api: RoomsClient, room: RemoteRoom): Promise<{ ctas: RemoteCta[]; folders: RemoteCtaFolder[] }> {
  try {
    return await api.listCtas(room.id);
  } catch (error) {
    if (error instanceof RoomsApiError && error.status === 404) return { ctas: room.ctas ?? [], folders: [] };
    throw error;
  }
}

/** A Calendar event of the brand a room's countdown can follow. */
export type RoomEventOption = { id: string; name: string; startsAt: string | null };

/**
 * The brand's Calendar events a room can count down to: from yesterday on (and the one already
 * linked, even if older), soonest first. startsAt = the event's date and start time in the
 * organization's zone (null without a time).
 */
export async function roomEventOptions(organizationId: string, brandId: string, zone: string, linkedId: string | null): Promise<RoomEventOption[]> {
  const db = tenantDb(organizationId);
  const since = new Date(Date.now() - 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const select = { id: true, name: true, eventDate: true, startTime: true } as const;
  const [rows, linked] = await Promise.all([
    db.calendarEvent.findMany({ where: { brandId, deletedAt: null, eventDate: { gte: since } }, select, orderBy: [{ eventDate: "asc" }, { startTime: "asc" }], take: 60 }),
    linkedId && /^[0-9a-f-]{36}$/i.test(linkedId) ? db.calendarEvent.findFirst({ where: { id: linkedId, brandId, deletedAt: null }, select }) : Promise.resolve(null),
  ]);
  const all = linked && !rows.some((r) => r.id === linked.id) ? [linked, ...rows] : rows;
  return all.map((e) => ({ id: e.id, name: e.name, startsAt: calendarStartIso(e.eventDate, e.startTime, zone) }));
}

export async function brandStream(api: RoomsClient, streamId: string, brandId: string): Promise<RemoteStream> {
  const stream = await api.getStream(streamId);
  if (stream.brandRef !== brandId) throw new RoomsApiError(404, "not_found", "That stream is not in this brand.");
  return stream;
}

/**
 * The room's theme. Another brand's theme is refused. A theme with no owner (made outside PubCommand,
 * maybe shared by other brands' rooms) can be looked at, but `owned` is false: saving copies it into a
 * new theme of this brand instead of changing it for everyone.
 */
export async function brandTheme(api: RoomsClient, room: RemoteRoom, brandId: string) {
  if (room.brandRef !== brandId) throw new RoomsApiError(404, "not_found", "That room is not in this brand.");
  const theme = await api.getTheme(room.themeId);
  if (theme.ownerRef && theme.ownerRef !== brandId) throw new RoomsApiError(404, "not_found", "That theme belongs to another brand.");
  return { theme, owned: theme.ownerRef === brandId };
}

/**
 * A room theme from the brand's branding (Settings → Brands → Brand defaults), then the
 * organization's color. Logos point at PubCommand's public brand-logo link on the organization's
 * host, only over https (Webinar Rooms accepts only https images) and only when the brand has one.
 */
export async function brandThemeDefaults(organizationId: string, brandId: string, origin: string): Promise<ThemeValues> {
  const db = tenantDb(organizationId);
  const [brand, org] = await Promise.all([
    db.pubBrandBranding.findFirst({
      where: { brandId },
      select: { primaryColor: true, accentColor: true, textColor: true, backgroundColor: true, headingFont: true, bodyFont: true, footerText: true, logoMime: true, logoOnDarkMime: true },
    }),
    db.organizationBranding.findFirst({ select: { primaryColor: true } }),
  ]);
  const https = /^https:\/\//i.test(origin);
  const logo = (slot: "dark" | "light") => `${origin}/p/rooms-logo/${brandId}/${slot}`;
  const hasLogo = Boolean(brand?.logoMime || brand?.logoOnDarkMime);
  return themeFromBranding({
    brand,
    orgPrimaryColor: org?.primaryColor ?? null,
    logos: https && hasLogo ? { dark: logo("dark"), light: logo("light") } : undefined,
  });
}

/** The brand's publications from Publication Setup, split free / paid (the same ids Websites members are entitled to). */
export async function roomPublications(organizationId: string, brandId: string) {
  const pubs = await sitePublications(organizationId, brandId);
  return {
    all: pubs.all.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    free: pubs.free.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    paid: pubs.paid.map((p) => ({ id: p.id, name: p.name, code: p.code })),
  };
}

export async function roomsZone(organizationId: string): Promise<string> {
  const settings = await tenantDb(organizationId).orgSettings.findUnique({ where: { organizationId }, select: { timezone: true } });
  return safeZone(settings?.timezone);
}

/** A date-time field (in the organization's time zone) → an ISO time, or null. */
export function localToIso(zone: string) {
  return (local: string) => zonedLocalToUtc(local, zone)?.toISOString() ?? null;
}

export function isoToLocal(iso: string | null | undefined, zone: string): string {
  return iso ? utcToZonedLocal(new Date(iso), zone) : "";
}

/** A Webinar Rooms error message for the page, or rethrow anything else (redirects included). */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof RoomsApiError) return error.message;
  throw error;
}

/**
 * Upload a room file (branding image or evergreen recording) to PubCommand's file storage and return
 * its public https link: <org host>/p/rooms-file/<brandId>/<uuid>.<ext>. The type comes from the
 * file's first bytes, never its name. Keys: org/<org>/brand/<brand>/rooms/<uuid>.<ext>.
 */
export async function uploadRoomFile(input: { organizationId: string; brandId: string; origin: string; file: File; want: "image" | "video" }) {
  const config = readS3Config();
  if (!config) throw new RoomsApiError(400, "storage", "File storage is not set up (S3_* variables), so files can't be uploaded yet.");
  if (!/^https:\/\//i.test(input.origin)) throw new RoomsApiError(400, "storage", "Uploads need the organization's https address (Webinar Rooms loads only https files).");
  const max = ROOM_FILE_MAX_BYTES[input.want];
  if (input.file.size > max) {
    throw new RoomsApiError(400, "form", input.want === "video" ? "That recording is over 55 MB. Put larger recordings on a video host and paste the https link." : "Images can be up to 5 MB.");
  }
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  const ext = sniffRoomFile(bytes);
  if (!ext || ROOM_FILE_TYPES[ext].kind !== input.want) {
    throw new RoomsApiError(400, "form", input.want === "video" ? "Upload an MP4 video." : "Upload a PNG, JPG, WebP, GIF or SVG image.");
  }
  const name = `${randomUUID()}.${ext}`;
  try {
    await s3Put(config, roomFileKey(input.organizationId, input.brandId, name), bytes, ROOM_FILE_TYPES[ext].mime);
  } catch {
    throw new RoomsApiError(502, "storage", "Could not save the file. Try again.");
  }
  return { name, url: `${input.origin.replace(/\/+$/, "")}/p/rooms-file/${input.brandId}/${name}`, size: bytes.length, ext };
}

export function roomFileKey(organizationId: string, brandId: string, name: string): string {
  return storagePrefix({ organizationId, brandId, moduleId: "rooms", objectKey: name });
}

/** Remove uploaded files that ended up unused (a later step failed). Best effort. */
export async function discardRoomFiles(organizationId: string, brandId: string, names: readonly string[]): Promise<void> {
  const config = readS3Config();
  if (!config) return;
  await Promise.all(names.map((name) => s3Delete(config, roomFileKey(organizationId, brandId, name)).catch(() => null)));
}

/** A file from the form, or null when none was picked. */
export function formFile(formData: FormData, key: string): File | null {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}

/** The value, or null when Webinar Rooms answers 404 (a build from before that feature). */
export async function unlessOlder<T>(step: Promise<T>): Promise<T | null> {
  try {
    return await step;
  } catch (error) {
    if (error instanceof RoomsApiError && error.status === 404) return null;
    throw error;
  }
}

/** The brand's own themes (ownerRef = brand id), newest change first. */
export async function brandThemes(api: RoomsClient, brandId: string): Promise<RemoteTheme[]> {
  const themes = (await api.listThemes(brandId)).filter((t) => t.ownerRef === brandId);
  return themes.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/**
 * The brand-wide parts of the room theme: the top bar and the chat rules. Every room has its own
 * theme (colors and logos can differ per room), so these are written to every theme of the brand,
 * and read from the newest theme that has them.
 */
export function brandShared(themes: readonly RemoteTheme[]): { topBar: RemoteTheme["topBar"] | null; chatRules: RemoteTheme["chatRules"] | null } {
  return {
    topBar: themes.find((t) => t.topBar && typeof t.topBar === "object")?.topBar ?? null,
    chatRules: themes.find((t) => t.chatRules && typeof t.chatRules === "object")?.chatRules ?? null,
  };
}

/** A theme's look as a create body (to copy a theme no brand owns into this brand). */
export function themeCopyBody(theme: RemoteTheme, brandId: string): Record<string, unknown> {
  const values: ThemeValues = { name: theme.name };
  for (const field of THEME_FIELDS) {
    const v = (theme as unknown as Record<string, unknown>)[field.key];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") values[field.key] = String(v);
  }
  return { ...themeApiBody(values), ownerRef: brandId };
}

/** A theme this brand owns (ownerRef = brand id), or a "not found" error. */
export async function ownedTheme(api: RoomsClient, themeId: string, brandId: string): Promise<RemoteTheme> {
  const theme = await api.getTheme(themeId);
  if (theme.ownerRef !== brandId) throw new RoomsApiError(404, "not_found", "That theme is not in this brand.");
  return theme;
}

/** The brand-wide top bar and chat rules as create-body parts, so a new theme matches the brand's others. */
export function sharedParts(shared: ReturnType<typeof brandShared>): Record<string, unknown> {
  return { ...(shared.topBar ? { topBar: shared.topBar } : {}), ...(shared.chatRules ? { chatRules: shared.chatRules } : {}) };
}

/**
 * Save a brand-wide theme part (topBar or chatRules) on every theme of the brand. A room in the
 * brand whose theme no brand owns gets its own copy first, so a shared theme is never changed.
 * Returns how many themes were updated.
 */
export async function saveBrandShared(api: RoomsClient, brandId: string, patch: { topBar?: Record<string, unknown>; chatRules?: Record<string, unknown> }): Promise<number> {
  const [themes, rooms] = await Promise.all([brandThemes(api, brandId), api.listRooms(brandId)]);
  const owned = new Set(themes.map((t) => t.id));
  for (const room of rooms) {
    if (owned.has(room.themeId)) continue;
    const theme = await api.getTheme(room.themeId);
    if (theme.ownerRef && theme.ownerRef !== brandId) continue;
    const copy = await api.createTheme({ ...themeCopyBody(theme, brandId), ...patch });
    await api.updateRoom(room.id, { themeId: copy.id });
    owned.add(copy.id);
  }
  await Promise.all(themes.map((t) => api.updateTheme(t.id, patch)));
  return owned.size;
}

/** The host of the brand's room address (brandRoomsOrigin), for the chat rules' default list of allowed link sites. */
export function roomsSiteDomain(roomsOrigin: string): string | null {
  try {
    return new URL(roomsOrigin).hostname;
  } catch {
    return null;
  }
}
