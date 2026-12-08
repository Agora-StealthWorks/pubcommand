import { readS3Config } from "@pubcommand/core";
import { organizationHasModule, resolveOrgBySlug } from "@pubcommand/db";
import { roomFileKey } from "@/features/rooms/server";
import { currentRequest } from "@/lib/request";
import { s3Open } from "@/lib/s3";
import { ROOM_FILE_NAME, ROOM_FILE_TYPES, type RoomFileExt } from "../../../../../../../../../../modules/rooms/rooms";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new Response("Not found", { status: 404 });

/**
 * A file staff uploaded for a room (branding image or evergreen recording):
 * <org host>/p/rooms-file/<brandId>/<uuid>.<ext>. Public, because viewers' browsers load it from the
 * room page, and only while the organization has the Rooms app. Streams from file storage with
 * Range support so recordings can seek.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; brandId: string; name: string }> }) {
  const { slug, brandId, name } = await params;
  if (!UUID.test(brandId) || !ROOM_FILE_NAME.test(name)) return notFound();
  const site = (await currentRequest()).site;
  if (site.kind !== "org" || site.slug !== slug) return notFound();
  const org = await resolveOrgBySlug(slug);
  if (!org || org.suspendedAt || !(await organizationHasModule(org.id, "rooms"))) return notFound();
  const config = readS3Config();
  if (!config) return notFound();
  const upstream = await s3Open(config, roomFileKey(org.id, brandId, name), request.headers.get("range")).catch(() => null);
  if (!upstream || (upstream.status !== 200 && upstream.status !== 206)) {
    await upstream?.body?.cancel();
    return upstream?.status === 416 ? new Response(null, { status: 416 }) : notFound();
  }
  const ext = name.split(".").pop() as RoomFileExt;
  const headers = new Headers({
    "content-type": ROOM_FILE_TYPES[ext].mime,
    "cache-control": "public, max-age=86400, immutable",
    "accept-ranges": "bytes",
    "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff",
    // SVG uploads must never run script.
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  for (const key of ["content-length", "content-range", "etag", "last-modified"]) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
