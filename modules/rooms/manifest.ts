import { defineModule } from "@pubcommand/core";

/**
 * Live Rooms: the admin for Webinar Rooms, the standalone live-room app (each brand's own domain, or live.pubcommand.com).
 * Rooms and streams live in that app; this module edits them through its admin API, per brand.
 */
export const manifest = defineModule({
  id: "rooms",
  slug: "rooms",
  name: "Live Rooms",
  description: "Webinar rooms for each brand: rooms, themes, streams, branding, sign-up gates, calls-to-action, live controls and private questions.",
  nav: [
    { label: "Rooms", href: "/rooms", permission: "rooms.read" },
    { label: "Themes", href: "/rooms/themes", permission: "rooms.read" },
    { label: "Streams", href: "/rooms/streams", permission: "rooms.read" },
    { label: "Chat rules", href: "/rooms/chat-rules", permission: "rooms.read" },
    { label: "User badges", href: "/rooms/badges", permission: "rooms.read" },
    { label: "Bots", href: "/rooms/bots", permission: "rooms.manage" },
    { label: "Moderators", href: "/rooms/moderators", permission: "rooms.manage" },
    { label: "Room address", href: "/rooms/address", permission: "rooms.manage" },
  ],
  routes: [
    { path: "/rooms", title: "Live Rooms" },
    { path: "/rooms/new", title: "New room" },
    { path: "/rooms/themes", title: "Room themes" },
    { path: "/rooms/themes/:id", title: "Edit theme" },
    { path: "/rooms/streams", title: "Streams" },
    { path: "/rooms/chat-rules", title: "Chat rules" },
    { path: "/rooms/badges", title: "User badges" },
    { path: "/rooms/bots", title: "Bots" },
    { path: "/rooms/moderators", title: "Moderators" },
    { path: "/rooms/address", title: "Room address" },
    { path: "/rooms/:id", title: "Room settings" },
    { path: "/rooms/:id/live", title: "Live controls" },
    { path: "/rooms/:id/theme", title: "Room branding" },
    { path: "/rooms/:id/ctas", title: "Calls-to-action" },
    { path: "/rooms/:id/entry", title: "Room entry" },
    { path: "/rooms/:id/links", title: "Room links" },
    { path: "/rooms/:id/signups", title: "Room sign-ups" },
  ],
  permissions: [
    { key: "rooms.read", description: "See rooms, streams and attendance reports" },
    { key: "rooms.write", description: "Create and edit rooms, their branding, sign-up gates and calls-to-action" },
    { key: "rooms.live", description: "Run a show: go live or offline, change mode, switch chat and Q&A, fire calls-to-action, read private questions" },
    { key: "rooms.manage", description: "Add, edit and delete streams (Amazon IVS channels) and chat bots, and set the brand's room address (its own domain)", access: "admin" },
  ],
  events: [],
  jobs: [{ name: "rooms.calendar-sync", description: "Copy Calendar event start times into the Webinar Rooms whose countdown follows them" }],
  settingsSchema: { type: "object", additionalProperties: false, properties: {} },
  planEntitlement: "rooms",
});
