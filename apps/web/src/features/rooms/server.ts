import { tenantDb } from "@pubcommand/db";
import { safeZone, utcToZonedLocal, zonedLocalToUtc } from "../../../../../modules/miniblog/time";
import { themeFromBranding, type ThemeValues } from "../../../../../modules/rooms/rooms";
import { sitePublications } from "@/features/websites/data";
import { RoomsApiError, type RemoteRoom, type RemoteStream, type RoomsClient } from "./client";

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
