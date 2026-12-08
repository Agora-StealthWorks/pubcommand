"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import {
  MODE_LABELS,
  ROOM_MODES,
  SIDEBARS,
  parseCtaForm,
  parseRoomForm,
  parseStreamForm,
  parseThemeForm,
  roomModeNow,
  slugify,
  themeApiBody,
  SLUG,
  type RoomMode,
} from "../../../../../modules/rooms/rooms";
import { RoomsApiError } from "./client";
import { roomsAction, withMessage } from "./guard";
import { apiErrorMessage, brandRoom, brandStream, brandTheme, brandThemeDefaults, localToIso, roomPublications, roomsZone } from "./server";

/**
 * Rooms server actions. Each one: permission check, brand check (the record's brandRef must be the
 * current brand), the Webinar Rooms admin API call, then an organization audit row. Errors from
 * Webinar Rooms come back to the page as ?error=.
 */

function text(formData: FormData, key: string, max = 200): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Runs an API step; a Webinar Rooms error (or a form problem thrown as one) becomes a message; redirects and other errors pass through. */
async function attempt<T>(step: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await step() };
  } catch (error) {
    return { ok: false, error: apiErrorMessage(error) };
  }
}

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function audit(ctx: Ctx, action: string, targetType: string, targetId: string, metadata: Record<string, string | number | boolean | null | string[]> = {}) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType, targetId, metadata: { brandId: ctx.brand.id, app: "rooms", ...metadata } });
}

// Rooms ----------------------------------------------------------------------------------------

export async function createRoomAction(formData: FormData) {
  const back = "/rooms/new";
  const ctx = await roomsAction("rooms.write", back);
  const title = text(formData, "title", 200);
  const slug = slugify(text(formData, "slug", 80) || title);
  const mode = text(formData, "mode") as RoomMode;
  const streamId = text(formData, "streamId", 64) || null;
  if (!title) redirect(withMessage(back, "error", "Give the room a title."));
  if (!SLUG.test(slug)) redirect(withMessage(back, "error", "The link name needs at least two letters or numbers."));
  if (!ROOM_MODES.includes(mode)) redirect(withMessage(back, "error", "Pick a mode."));
  const result = await attempt(async () => {
    if (streamId) await brandStream(ctx.api, streamId, ctx.brand.id);
    // Check the link name first, so a taken name never leaves a theme behind.
    if (await ctx.api.slugTaken(slug)) throw new RoomsApiError(409, "already_exists", "That link name is already used by another room.");
    // Every room starts with its own theme in the brand's look; the theme editor changes it.
    const look = await brandThemeDefaults(ctx.resolved.id, ctx.brand.id, ctx.origin);
    const theme = await ctx.api.createTheme(themeApiBody({ ...look, name: `${title} look`.slice(0, 120), ownerRef: ctx.brand.id }));
    const room = await ctx.api.createRoom({ brandRef: ctx.brand.id, themeId: theme.id, streamId, slug, title, mode, gate: "SIGNUP", sidebar: mode === "LIVE_CHAT" ? "CHAT" : "QA" });
    return { room, theme };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { room, theme } = result.value;
  await audit(ctx, "rooms.room.created", "room", room.id, { slug: room.slug, mode: room.mode, streamId: room.streamId, themeId: theme.id });
  redirect(withMessage(`/rooms/${room.id}`, "notice", "Room created in the brand's look. Set who may enter, then go live from Live controls."));
}

export async function updateRoomAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const [streams, pubs, zone] = await Promise.all([ctx.api.listStreams(ctx.brand.id), roomPublications(ctx.resolved.id, ctx.brand.id), roomsZone(ctx.resolved.id)]);
    const parsed = parseRoomForm(
      formData,
      { streamIds: streams.map((s) => s.id), paidPublicationIds: pubs.paid.map((p) => p.id), freePublicationIds: pubs.free.map((p) => p.id) },
      localToIso(zone),
    );
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    const room = await ctx.api.updateRoom(roomId, parsed.values);
    return { room, fields: Object.keys(parsed.values) };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { room } = result.value;
  await audit(ctx, "rooms.room.updated", "room", room.id, { slug: room.slug, gate: room.gate, streamId: room.streamId, accessPublicationIds: room.accessPublicationIds, signupPublicationIds: room.signupPublicationIds });
  redirect(withMessage(back, "notice", "Room saved."));
}

// Live controls --------------------------------------------------------------------------------

export async function setRoomStatusAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const status = text(formData, "status") === "LIVE" ? "LIVE" : "OFFLINE";
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    return ctx.api.setStatus(roomId, status);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, status === "LIVE" ? "rooms.room.went_live" : "rooms.room.went_offline", "room", roomId, { slug: result.value.slug });
  redirect(withMessage(back, "notice", status === "LIVE" ? "The room is live." : "The room is offline."));
}

export async function setRoomModeAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const mode = text(formData, "mode") as RoomMode;
  if (!ROOM_MODES.includes(mode)) redirect(withMessage(back, "error", "Pick a mode."));
  const result = await attempt(async () => {
    const before = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const room = await ctx.api.setMode(roomId, mode);
    return { before: roomModeNow(before).mode, room };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.room.mode_changed", "room", roomId, { from: result.value.before, to: mode });
  redirect(withMessage(back, "notice", `Switching to ${MODE_LABELS[mode]}: viewers see a 3-2-1 countdown.`));
}

export async function setSidebarAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const sidebar = text(formData, "sidebar") as (typeof SIDEBARS)[number];
  if (!SIDEBARS.includes(sidebar)) redirect(withMessage(back, "error", "Pick Chat or Q&A box."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    return ctx.api.updateRoom(roomId, { sidebar });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.room.sidebar_changed", "room", roomId, { sidebar });
  redirect(withMessage(back, "notice", sidebar === "CHAT" ? "Viewers now see the chat." : "Viewers now see the Q&A box."));
}

// Theme ----------------------------------------------------------------------------------------

export async function saveThemeAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/theme`;
  const ctx = await roomsAction("rooms.write", back);
  const useBrand = text(formData, "intent") === "brand";
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const { theme, owned } = await brandTheme(ctx.api, room, ctx.brand.id);
    let values: Record<string, string>;
    if (useBrand) values = { ...(await brandThemeDefaults(ctx.resolved.id, ctx.brand.id, ctx.origin)), name: theme.name };
    else {
      const parsed = parseThemeForm(formData);
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      values = parsed.values;
    }
    const body = { ...themeApiBody(values), ownerRef: ctx.brand.id };
    if (owned) {
      await ctx.api.updateTheme(theme.id, body);
      return { themeId: theme.id };
    }
    // A theme no brand owns may be shared with other brands' rooms: give this room its own copy.
    const copy = await ctx.api.createTheme(body);
    await ctx.api.updateRoom(room.id, { themeId: copy.id });
    return { themeId: copy.id };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, useBrand ? "rooms.theme.reset_to_brand" : "rooms.theme.updated", "room_theme", result.value.themeId, { roomId });
  redirect(withMessage(back, "notice", useBrand ? "Theme reset to the brand's look. Open rooms repaint without a reload." : "Theme saved. Open rooms repaint without a reload."));
}

// Streams --------------------------------------------------------------------------------------

export async function saveStreamAction(formData: FormData) {
  const streamId = text(formData, "streamId", 64);
  const back = "/rooms/streams";
  const ctx = await roomsAction("rooms.manage", back);
  const result = await attempt(async () => {
    const pubs = await roomPublications(ctx.resolved.id, ctx.brand.id);
    const parsed = parseStreamForm(formData, pubs.all.map((p) => p.id));
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (streamId) {
      await brandStream(ctx.api, streamId, ctx.brand.id);
      return { stream: await ctx.api.updateStream(streamId, parsed.values), created: false };
    }
    return { stream: await ctx.api.createStream({ ...parsed.values, brandRef: ctx.brand.id }), created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { stream, created } = result.value;
  await audit(ctx, created ? "rooms.stream.created" : "rooms.stream.updated", "room_stream", stream.id, { publicationId: stream.publicationRef });
  redirect(withMessage(back, "notice", created ? "Stream added." : "Stream saved."));
}

export async function deleteStreamAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const streamId = text(formData, "streamId", 64);
  const back = "/rooms/streams";
  const ctx = await roomsAction("rooms.manage", back);
  const result = await attempt(async () => {
    const stream = await brandStream(ctx.api, streamId, ctx.brand.id);
    await ctx.api.deleteStream(streamId);
    return stream;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.stream.deleted", "room_stream", streamId, { publicationId: result.value.publicationRef });
  redirect(withMessage(back, "notice", "Stream deleted."));
}

// Calls-to-action ------------------------------------------------------------------------------

export async function saveCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const parsed = parseCtaForm(formData, localToIso(await roomsZone(ctx.resolved.id)));
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (ctaId) {
      if (!room.ctas?.some((c) => c.id === ctaId)) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
      return { cta: await ctx.api.updateCta(ctaId, parsed.values), created: false };
    }
    return { cta: await ctx.api.createCta(roomId, { ...parsed.values, sortOrder: room.ctas?.length ?? 0 }), created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { cta, created } = result.value;
  await audit(ctx, created ? "rooms.cta.created" : "rooms.cta.updated", "room_cta", cta.id, { roomId, kind: cta.kind, trigger: cta.trigger });
  redirect(withMessage(back, "notice", created ? "Call-to-action added." : "Call-to-action saved."));
}

export async function deleteCtaAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const cta = room.ctas?.find((c) => c.id === ctaId);
    if (!cta) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
    await ctx.api.deleteCta(ctaId);
    return { kind: cta.kind };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta.deleted", "room_cta", ctaId, { roomId, kind: result.value.kind });
  redirect(withMessage(back, "notice", "Call-to-action deleted."));
}

/** Fire (show) or hide a call-to-action for everyone in the room now. */
export async function showCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const show = text(formData, "show") === "yes";
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    if (!room.ctas?.some((c) => c.id === ctaId)) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
    return { cta: await ctx.api.showCta(ctaId, show) };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, show ? "rooms.cta.fired" : "rooms.cta.hidden", "room_cta", ctaId, { roomId, kind: result.value.cta.kind });
  redirect(withMessage(back, "notice", show ? `"${result.value.cta.name}" is on screen.` : `"${result.value.cta.name}" is hidden.`));
}

// Private questions ----------------------------------------------------------------------------

export async function questionStatusAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const questionId = text(formData, "questionId", 64);
  const status = text(formData, "status");
  const back = `/rooms/${roomId}/live`;
  if (status === "ARCHIVED") await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.live", back);
  if (status !== "NEW" && status !== "ANSWERED" && status !== "ARCHIVED") redirect(withMessage(back, "error", "Pick what to do with the question."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    // Only the list the question is in now (the page sends it), to stay under Webinar Rooms' 500-row page.
    const from = text(formData, "from");
    const questions = await ctx.api.listQuestions(roomId, from === "NEW" || from === "ANSWERED" || from === "ARCHIVED" ? from : undefined);
    if (!questions.some((q) => q.id === questionId)) throw new RoomsApiError(400, "form", "That question is not in this room.");
    return { question: await ctx.api.updateQuestion(questionId, { status }) };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  // The question text stays out of the audit row: it is a viewer's private message.
  await audit(ctx, `rooms.question.${status.toLowerCase()}`, "room_question", questionId, { roomId });
  redirect(back);
}
