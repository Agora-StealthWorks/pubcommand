"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import {
  MODE_LABELS,
  ROOM_MODES,
  SIDEBARS,
  THEME_FIELDS,
  parseChannelForm,
  parseCtaForm,
  parseFolderForm,
  parseHostPost,
  parseRoomForm,
  parseScript,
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
import {
  apiErrorMessage,
  brandRoom,
  roomCtas,
  brandStream,
  brandTheme,
  brandThemeDefaults,
  discardRoomFiles,
  formFile,
  localToIso,
  roomPublications,
  roomsZone,
  uploadRoomFile,
} from "./server";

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
  await audit(ctx, "rooms.room.updated", "room", room.id, {
    slug: room.slug,
    gate: room.gate,
    gateStyle: room.gateStyle ?? null,
    streamId: room.streamId,
    videoSource: room.videoSource ?? null,
    videoWidth: room.videoWidth ?? null,
    evergreenEveryMinutes: room.evergreenEveryMinutes ?? null,
    accessPublicationIds: room.accessPublicationIds,
    signupPublicationIds: room.signupPublicationIds,
  });
  redirect(withMessage(back, "notice", "Room saved."));
}

/** Upload an MP4 recording for Evergreen to PubCommand's file storage and use it as the room's recording. */
export async function uploadRecordingAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const file = formFile(formData, "recording");
  if (!file) redirect(withMessage(back, "error", "Pick an MP4 file to upload."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const upload = await uploadRoomFile({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, origin: ctx.origin, file, want: "video" });
    try {
      // The old length belongs to the old recording: staff type the new one in Settings.
      await ctx.api.updateRoom(roomId, { recordingUrl: upload.url, recordingSeconds: null });
    } catch (error) {
      await discardRoomFiles(ctx.resolved.id, ctx.brand.id, [upload.name]);
      throw error;
    }
    return upload;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.recording.uploaded", "room_file", result.value.name, { roomId, size: result.value.size });
  redirect(withMessage(back, "notice", "Recording uploaded and set for this room. Add its length so Evergreen knows when a showing ends."));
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
  const uploaded: string[] = [];
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const { theme, owned } = await brandTheme(ctx.api, room, ctx.brand.id);
    let values: Record<string, string>;
    if (useBrand) values = { ...(await brandThemeDefaults(ctx.resolved.id, ctx.brand.id, ctx.origin)), name: theme.name };
    else {
      // Images are uploads, never typed links: a new file replaces the image, "Remove" clears it,
      // otherwise the saved image stays (read from the theme, not from the form).
      const images: Record<string, string> = {};
      for (const field of THEME_FIELDS.filter((f) => f.kind === "image")) {
        const file = formFile(formData, `${field.key}File`);
        if (file) {
          const upload = await uploadRoomFile({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, origin: ctx.origin, file, want: "image" });
          images[field.key] = upload.url;
          uploaded.push(upload.name);
        } else if (text(formData, `${field.key}Remove`) === "on") images[field.key] = "";
        else images[field.key] = String((theme as unknown as Record<string, unknown>)[field.key] ?? "");
      }
      const parsed = parseThemeForm({ get: (key: string) => (key in images ? images[key] : formData.get(key)) });
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      values = parsed.values;
    }
    const body = { ...themeApiBody(values), ownerRef: ctx.brand.id };
    if (owned) {
      await ctx.api.updateTheme(theme.id, body);
      return { themeId: theme.id, uploaded };
    }
    // A theme no brand owns may be shared with other brands' rooms: give this room its own copy.
    const copy = await ctx.api.createTheme(body);
    await ctx.api.updateRoom(room.id, { themeId: copy.id });
    return { themeId: copy.id, uploaded };
  });
  if (!result.ok) {
    // Files uploaded before a later step failed are not used by any theme.
    await discardRoomFiles(ctx.resolved.id, ctx.brand.id, uploaded);
    redirect(withMessage(back, "error", result.error));
  }
  await audit(ctx, useBrand ? "rooms.theme.reset_to_brand" : "rooms.theme.updated", "room_theme", result.value.themeId, { roomId, uploadedFiles: result.value.uploaded });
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

/** "?folder=…" for a page's folder view (all, none or an id-shaped value; the page re-checks it). */
function viewQuery(formData: FormData): string {
  const view = text(formData, "view", 64);
  return view && view !== "all" && /^[A-Za-z0-9_-]+$/.test(view) ? `?folder=${view}` : "";
}

/** The CTA's folder must be one of this room's folders (Webinar Rooms' folder routes are not room-scoped). */
function checkFolder(folderId: string | null, folders: { id: string }[]) {
  if (folderId && !folders.some((f) => f.id === folderId)) throw new RoomsApiError(400, "form", "That folder is not in this room.");
}

export async function saveCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const parsed = parseCtaForm(formData, localToIso(await roomsZone(ctx.resolved.id)));
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    const { folders } = await roomCtas(ctx.api, room);
    checkFolder(parsed.values.folderId, folders);
    if (ctaId) {
      if (!room.ctas?.some((c) => c.id === ctaId)) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
      return { cta: await ctx.api.updateCta(ctaId, parsed.values), created: false };
    }
    return { cta: await ctx.api.createCta(roomId, { ...parsed.values, sortOrder: room.ctas?.length ?? 0 }), created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { cta, created } = result.value;
  await audit(ctx, created ? "rooms.cta.created" : "rooms.cta.updated", "room_cta", cta.id, {
    roomId,
    kind: cta.kind,
    trigger: cta.trigger,
    folderId: cta.folderId ?? null,
    ownColors: [cta.colorBg, cta.colorText, cta.colorButton, cta.colorButtonText].some(Boolean),
  });
  redirect(withMessage(back, "notice", created ? "Call-to-action added." : "Call-to-action saved."));
}

/** File a call-to-action in another folder (or "No folder"). */
export async function moveCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const folderId = text(formData, "folderId", 64) || null;
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    if (!room.ctas?.some((c) => c.id === ctaId)) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
    const { folders } = await roomCtas(ctx.api, room);
    checkFolder(folderId, folders);
    return { cta: await ctx.api.updateCta(ctaId, { folderId }), folder: folders.find((f) => f.id === folderId)?.name ?? null };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta.moved", "room_cta", ctaId, { roomId, folderId });
  redirect(withMessage(back, "notice", result.value.folder ? `Moved to "${result.value.folder}".` : "Moved to No folder."));
}

export async function deleteCtaAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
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

/** Add a CTA folder to a room, or rename / reorder one. */
export async function saveCtaFolderAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const folderId = text(formData, "folderId", 64);
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const parsed = parseFolderForm(formData);
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    const { folders } = await ctx.api.listCtas(roomId);
    if (folderId) {
      checkFolder(folderId, folders);
      return { folder: await ctx.api.updateCtaFolder(folderId, parsed.values), created: false };
    }
    return { folder: await ctx.api.createCtaFolder(roomId, { sortOrder: folders.length, ...parsed.values }), created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { folder, created } = result.value;
  await audit(ctx, created ? "rooms.cta_folder.created" : "rooms.cta_folder.updated", "room_cta_folder", folder.id, { roomId });
  redirect(withMessage(created ? `/rooms/${roomId}/ctas?folder=${folder.id}` : back, "notice", created ? `Folder "${folder.name}" added.` : "Folder saved."));
}

/** Delete a CTA folder; its calls-to-action move to "No folder". */
export async function deleteCtaFolderAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const roomId = text(formData, "roomId", 64);
  const folderId = text(formData, "folderId", 64);
  const back = `/rooms/${roomId}/ctas`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const folder = (await ctx.api.listCtas(roomId)).folders.find((f) => f.id === folderId);
    if (!folder) throw new RoomsApiError(400, "form", "That folder is not in this room.");
    await ctx.api.deleteCtaFolder(folderId);
    return folder;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta_folder.deleted", "room_cta_folder", folderId, { roomId });
  redirect(withMessage(back, "notice", `Folder "${result.value.name}" deleted. Its calls-to-action are now in No folder.`));
}

/**
 * Fire (show) or hide calls-to-action for everyone in the room now: one (a card's own button,
 * `single` = "<id>:yes|no"), the ticked ones (`ctaIds` + `show`), or a whole folder (`folderId` + `show`).
 */
export async function showCtasAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.live", back);
  const single = /^([A-Za-z0-9_-]{1,64}):(yes|no)$/.exec(text(formData, "single", 80));
  const show = single ? single[2] === "yes" : text(formData, "show") === "yes";
  const folderId = single ? "" : text(formData, "folderId", 64);
  const picked = single ? [single[1]] : [...new Set(formData.getAll("ctaIds").filter((v): v is string => typeof v === "string"))].slice(0, 100);
  if (!folderId && picked.length === 0) redirect(withMessage(back, "error", "Tick at least one call-to-action first."));
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const inRoom = new Set((room.ctas ?? []).map((c) => c.id));
    if (folderId) {
      const folder = (await ctx.api.listCtas(roomId)).folders.find((f) => f.id === folderId);
      if (!folder) throw new RoomsApiError(400, "form", "That folder is not in this room.");
      await ctx.api.showCtas(roomId, { show, folderId });
      // Audit the folder's CTAs as this page knew them (the answer may list the whole room).
      return { ids: (room.ctas ?? []).filter((c) => c.folderId === folderId).map((c) => c.id), label: `Folder "${folder.name}"` };
    }
    if (picked.some((id) => !inRoom.has(id))) throw new RoomsApiError(400, "form", "That call-to-action is not in this room.");
    // One CTA goes through the single route (works on every Webinar Rooms build); several in one update.
    if (picked.length === 1) {
      const cta = await ctx.api.showCta(picked[0], show);
      return { ids: [cta.id], label: `"${cta.name}"` };
    }
    await ctx.api.showCtas(roomId, { show, ctaIds: picked });
    return { ids: picked, label: `${picked.length} calls-to-action` };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  for (const id of result.value.ids) {
    await audit(ctx, show ? "rooms.cta.fired" : "rooms.cta.hidden", "room_cta", id, { roomId, together: result.value.ids.length, folderId: folderId || null });
  }
  redirect(withMessage(back, "notice", `${result.value.label} ${show ? "on screen" : "hidden"}.`));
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

// Chat -----------------------------------------------------------------------------------------

/** Add a chat channel to a room, or rename / reorder / make staff-only. */
export async function saveChannelAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const channelId = text(formData, "channelId", 64);
  const back = `/rooms/${roomId}/chat`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const parsed = parseChannelForm(formData);
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (channelId) {
      // Channel ids are checked against this room's channels: Webinar Rooms' channel routes are not room-scoped.
      if (!(await ctx.api.listChannels(roomId)).some((c) => c.id === channelId)) throw new RoomsApiError(400, "form", "That channel is not in this room.");
      return { channel: await ctx.api.updateChannel(channelId, parsed.values), created: false };
    }
    return { channel: await ctx.api.createChannel(roomId, parsed.values), created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { channel, created } = result.value;
  await audit(ctx, created ? "rooms.channel.created" : "rooms.channel.updated", "room_channel", channel.id, { roomId, staffOnly: channel.staffOnly });
  redirect(withMessage(back, "notice", created ? `Channel "${channel.name}" added.` : "Channel saved."));
}

export async function deleteChannelAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const roomId = text(formData, "roomId", 64);
  const channelId = text(formData, "channelId", 64);
  const back = `/rooms/${roomId}/chat`;
  const ctx = await roomsAction("rooms.write", back);
  if (text(formData, "confirm") !== "on") redirect(withMessage(back, "error", "Tick \"Delete its messages too\" to delete a channel."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const channel = (await ctx.api.listChannels(roomId)).find((c) => c.id === channelId);
    if (!channel) throw new RoomsApiError(400, "form", "That channel is not in this room.");
    await ctx.api.deleteChannel(channelId);
    return channel;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.channel.deleted", "room_channel", channelId, { roomId });
  redirect(withMessage(back, "notice", `Channel "${result.value.name}" and its messages deleted.`));
}

/** Hide a chat message for everyone (or restore it). */
export async function setMessageHiddenAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const messageId = text(formData, "messageId", 64);
  const hidden = text(formData, "hidden") === "yes";
  const back = `/rooms/${roomId}/live`;
  if (hidden) await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.live", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    // The message must be one of this room's (the moderation list: the latest 200).
    if (!(await ctx.api.listMessages(roomId)).some((m) => m.id === messageId)) throw new RoomsApiError(400, "form", "That message is not in this room's recent chat.");
    await ctx.api.setMessageHidden(messageId, hidden);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  // The message text and the viewer's name stay out of the audit row.
  await audit(ctx, hidden ? "rooms.message.hidden" : "rooms.message.restored", "room_message", messageId, { roomId });
  redirect(withMessage(back, "notice", hidden ? "Message hidden for everyone." : "Message restored."));
}

/** Post in the room's chat as the host (staff-only channels included). */
export async function hostPostAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const channels = await ctx.api.listChannels(roomId);
    const parsed = parseHostPost(formData, channels.map((c) => c.id));
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    return ctx.api.postMessage(roomId, parsed.values);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.message.posted", "room_message", result.value.id, { roomId, channelId: result.value.channelId });
  redirect(withMessage(back, "notice", "Posted."));
}

/** Replace the evergreen chat script (the messages shown at set seconds of the recording). */
export async function saveScriptAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/chat`;
  const raw = formData.get("script");
  const parsed = parseScript(typeof raw === "string" ? raw.slice(0, 1_500_000) : "");
  // Clearing the script removes every scripted message: it needs the delete gate and a ticked box.
  if (parsed.ok && parsed.values.length === 0) await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (parsed.values.length === 0 && text(formData, "confirmClear") !== "on") {
      const saved = await ctx.api.getScript(roomId);
      if (saved.length) throw new RoomsApiError(400, "form", "The script is empty. Tick \"Clear the whole script\" to remove every scripted message.");
    }
    return ctx.api.putScript(roomId, parsed.values);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.script.replaced", "room", roomId, { count: result.value.count });
  redirect(withMessage(back, "notice", `Chat script saved: ${result.value.count} message${result.value.count === 1 ? "" : "s"}.`));
}
