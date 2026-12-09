import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { canRooms, type RoomsPermission } from "../../../../../modules/rooms/access";
import { roomsClient, roomsConfig } from "./client";

/**
 * Page and action guards for Rooms: plan entitlement + the permission on every page, action and
 * route. Rooms work per brand (the brand switcher's brand), so a brand is required.
 */
export async function roomsPage(slug: string, permission: RoomsPermission = "rooms.read") {
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") return { kind: "missing" as const };
  if (!ctx.subject.entitledModuleIds.includes("rooms")) return { kind: "denied" as const, title: "Live Rooms is turned off for this organization" };
  if (!canRooms(ctx.subject, ctx.scope, permission)) return { kind: "denied" as const, title: "You do not have access to Rooms" };
  if (!ctx.brand) return { kind: "denied" as const, title: "Add a brand in Settings → Brands first" };
  const config = roomsConfig();
  return {
    kind: "ok" as const,
    ctx: { ...ctx, brand: ctx.brand },
    /** Null when ROOMS_API_URL / ROOMS_API_TOKEN are not set. */
    api: config ? roomsClient(actorRef(ctx.auth.user.id), config) : null,
    can: {
      write: canRooms(ctx.subject, ctx.scope, "rooms.write"),
      live: canRooms(ctx.subject, ctx.scope, "rooms.live"),
      manage: canRooms(ctx.subject, ctx.scope, "rooms.manage"),
    },
  };
}

/** Server-action guard. Redirects back with a message instead of throwing. */
export async function roomsAction(permission: RoomsPermission, back = "/rooms") {
  const request = await currentRequest();
  if (request.site.kind !== "org") redirect("/");
  const ctx = await getOrgContext(request.site.slug);
  if (ctx.kind !== "ok") redirect("/");
  if (!canRooms(ctx.subject, ctx.scope, permission)) redirect(withMessage(back, "error", "You do not have permission to do that."));
  if (!ctx.brand) redirect(withMessage(back, "error", "Add a brand in Settings first."));
  const config = roomsConfig();
  if (!config) redirect(withMessage(back, "error", "Rooms is not connected yet (ROOMS_API_URL and ROOMS_API_TOKEN)."));
  return { ...ctx, brand: ctx.brand, actorId: ctx.auth.user.id, origin: request.origin, api: roomsClient(actorRef(ctx.auth.user.id), config) };
}

/** Who Webinar Rooms records in its own audit trail: the PubCommand user id, never an email. */
export function actorRef(userId: string): string {
  return `pubcommand:${userId}`;
}

/** Adds ?error= or ?notice= to a path, keeping a #section at the end where browsers read it. */
export function withMessage(path: string, kind: "error" | "notice", message: string): string {
  const hashAt = path.indexOf("#");
  const hash = hashAt >= 0 ? path.slice(hashAt) : "";
  const [base, query = ""] = (hashAt >= 0 ? path.slice(0, hashAt) : path).split("?");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.delete("notice");
  params.set(kind, message);
  return `${base}?${params.toString()}${hash}`;
}
