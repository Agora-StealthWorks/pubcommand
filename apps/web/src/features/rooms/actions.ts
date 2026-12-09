"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay, rootDomain } from "@/lib/auth";
import { brandRoomsOrigin } from "./brand-host";
import {
  MODE_LABELS,
  ROOM_MODES,
  SIDEBARS,
  THEME_FIELDS,
  parseChannelForm,
  CTA_KIND_FIELDS,
  CTA_KINDS,
  SHORT_CODE,
  ctaOnAir,
  type CtaKind,
  parseBeforeShow,
  parseCountdownLook,
  parseCtaForm,
  parseEntryForm,
  parseEvergreenPlan,
  parseOffAir,
  parseRecording,
  parseResources,
  parseFolderForm,
  parseHostPost,
  parseRoomForm,
  parseScript,
  parseStreamForm,
  parseThemeForm,
  roomModeNow,
  slugify,
  themeApiBody,
  themeUsage,
  roomSlugProblem,
  roomUpdateValues,
  roomsAt,
  type RoomMode,
  EVENT_CHAT_ACTIONS,
  MODE_HAS_EVENT_CHATS,
  TOP_BAR_MODE_API,
  chatRulesAudit,
  eventChatsApiBody,
  parseBotForm,
  parseChannelBots,
  parseChatRules,
  parseEventChats,
  parseTopBar,
  topBarApiBody,
  topBarModeOf,
  type EventChatAction,
} from "../../../../../modules/rooms/rooms";
import { removeBotKey, saveBotKey } from "./bot-key";
import { RoomsApiError } from "./client";
import { roomsAction, withMessage } from "./guard";
import { autoOrgRoomAddress } from "./org-address";
import {
  apiErrorMessage,
  brandRoom,
  roomCtas,
  roomEventOptions,
  brandStream,
  brandTheme,
  brandThemeDefaults,
  discardRoomFiles,
  formFile,
  localToIso,
  roomPublications,
  roomsZone,
  uploadRoomFile,
  brandShared,
  brandThemes,
  roomsSiteDomain,
  saveBrandShared,
  themeCopyBody,
  ownedTheme,
  sharedParts,
  unlessOlder,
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
async function attempt<T>(
  step: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await step() };
  } catch (error) {
    return { ok: false, error: apiErrorMessage(error) };
  }
}

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function audit(
  ctx: Ctx,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, string | number | boolean | null | string[]> = {},
) {
  return appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.actorId,
    action,
    targetType,
    targetId,
    metadata: { brandId: ctx.brand.id, app: "rooms", ...metadata },
  });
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
  const slugError = roomSlugProblem(slug);
  if (slugError) redirect(withMessage(back, "error", slugError));
  if (!ROOM_MODES.includes(mode))
    redirect(withMessage(back, "error", "Pick a mode."));
  // A brand's first room may give the brand the organization's room address (org-address.ts).
  let hadRooms = true;
  const result = await attempt(async () => {
    if (streamId) await brandStream(ctx.api, streamId, ctx.brand.id);
    hadRooms = (await ctx.api.listRooms(ctx.brand.id)).length > 0;
    // Check the link name first, so a taken name never leaves a theme behind.
    if (await ctx.api.slugTaken(slug))
      throw new RoomsApiError(
        409,
        "already_exists",
        "That link name is already used by another room.",
      );
    // Every room starts with its own theme in the brand's look; the theme editor changes it.
    const look = await brandThemeDefaults(
      ctx.resolved.id,
      ctx.brand.id,
      ctx.origin,
    );
    // The brand's top bar and chat rules (kept on every theme of the brand) come along.
    const shared = brandShared(await brandThemes(ctx.api, ctx.brand.id));
    const theme = await ctx.api.createTheme({
      ...themeApiBody({
        ...look,
        name: `${title} look`.slice(0, 120),
        ownerRef: ctx.brand.id,
      }),
      ...(shared.topBar ? { topBar: shared.topBar } : {}),
      ...(shared.chatRules ? { chatRules: shared.chatRules } : {}),
    });
    const room = await ctx.api.createRoom({
      brandRef: ctx.brand.id,
      themeId: theme.id,
      streamId,
      slug,
      title,
      mode,
      gate: "SIGNUP",
      sidebar: mode === "LIVE_CHAT" ? "CHAT" : "QA",
    });
    return { room, theme };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { room, theme } = result.value;
  await audit(ctx, "rooms.room.created", "room", room.id, {
    slug: room.slug,
    mode: room.mode,
    streamId: room.streamId,
    themeId: theme.id,
  });
  const orgHost = await autoOrgRoomAddress({
    api: ctx.api,
    organizationId: ctx.resolved.id,
    orgSlug: ctx.resolved.slug,
    brandId: ctx.brand.id,
    actorId: ctx.actorId,
    rootDomain: rootDomain(),
    hadRooms,
  });
  redirect(
    withMessage(
      `/rooms/${room.id}`,
      "notice",
      `Room created in the brand's look.${orgHost ? ` ${ctx.brand.name}'s rooms open on ${roomsAt(`https://${orgHost}`, "/")}.` : ""} Set who may enter, then go live from Live controls.`,
    ),
  );
}

/** Rooms list → Duplicate: a copy of the room with its own theme, off air, then its Settings. */
export async function duplicateRoomAction(formData: FormData) {
  const back = "/rooms";
  const ctx = await roomsAction("rooms.write", back);
  const roomId = text(formData, "roomId", 64);
  const title = text(formData, "title", 200);
  const slug = slugify(text(formData, "slug", 80));
  if (!title) redirect(withMessage(back, "error", "Give the copy a name."));
  const slugError = roomSlugProblem(slug, "The address needs at least two letters or numbers.");
  if (slugError) redirect(withMessage(back, "error", slugError));
  let source: Awaited<ReturnType<typeof brandRoom>>;
  let copy: Awaited<ReturnType<typeof brandRoom>>;
  try {
    source = await brandRoom(ctx.api, roomId, ctx.brand.id);
    copy = await ctx.api.duplicateRoom(source.id, { title, slug });
  } catch (error) {
    if (error instanceof RoomsApiError && error.status === 409) redirect(withMessage(back, "error", `The address "${slug}" is already used by another room. Pick another.`));
    if (error instanceof RoomsApiError && error.status === 404 && error.code !== "not_found") redirect(withMessage(back, "error", "Duplicating rooms needs the latest Webinar Rooms update."));
    redirect(withMessage(back, "error", apiErrorMessage(error)));
  }
  // The copy points at the original's theme; every room has its own, so changing one look never changes the other.
  let themeId: string | null = null;
  if (copy.themeId) {
    const own = await attempt(async () => {
      const theme = await ctx.api.getTheme(copy.themeId);
      const made = await ctx.api.createTheme({
        ...themeCopyBody({ ...theme, name: `${title} look`.slice(0, 120) }, ctx.brand.id),
        ...(theme.topBar ? { topBar: theme.topBar } : {}),
        ...(theme.chatRules ? { chatRules: theme.chatRules } : {}),
      });
      await ctx.api.updateRoom(copy.id, { themeId: made.id });
      return made.id;
    });
    if (own.ok) themeId = own.value;
  }
  await audit(ctx, "rooms.room.duplicated", "room", copy.id, { from: source.id, slug: copy.slug, themeId });
  redirect(
    withMessage(
      `/rooms/${copy.id}`,
      "notice",
      themeId || !copy.themeId
        ? `Copied from "${source.title}". It is off air; sign-ups, questions and chat messages were not copied.`
        : `Copied from "${source.title}", but it still shares that room's look: saving Branding here gives it its own.`,
    ),
  );
}

export async function updateRoomAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const before = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const streams = await ctx.api.listStreams(ctx.brand.id);
    const parsed = parseRoomForm(formData, {
      streamIds: streams.map((s) => s.id),
      currentSlug: before.slug,
    });
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    const values = roomUpdateValues(parsed.values, before.slug);
    // General → Theme: only one of this brand's own themes.
    const themeId = text(formData, "themeId", 64);
    const themeChange = themeId && themeId !== before.themeId ? (await ownedTheme(ctx.api, themeId, ctx.brand.id)).id : null;
    const room = await ctx.api.updateRoom(roomId, { ...values, ...(themeChange ? { themeId: themeChange } : {}) });
    return { room, themeChange, fromTheme: before.themeId };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { room, themeChange, fromTheme } = result.value;
  await audit(ctx, "rooms.room.updated", "room", room.id, {
    slug: room.slug,
    streamId: room.streamId,
    videoSource: room.videoSource ?? null,
    videoWidth: room.videoWidth ?? null,
  });
  if (themeChange) await audit(ctx, "rooms.room.theme_changed", "room", room.id, { themeId: themeChange, fromThemeId: fromTheme });
  redirect(withMessage(back, "notice", "Room saved."));
}

/** The Entry tab: who gets in, the layout, the entry page and the sign-up card. */
export async function saveEntryAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/entry`;
  const ctx = await roomsAction("rooms.write", back);
  const heroFile = formFile(formData, "heroFile");
  const photoFile = formFile(formData, "hostPhotoFile");
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const pubs = await roomPublications(ctx.resolved.id, ctx.brand.id);
    const heroKind = text(formData, "heroKind", 10);
    const uploaded: string[] = [];
    // A stored hero only carries over while its kind stays the same (a picture is not a video).
    let heroUrl =
      room.entry?.hero?.kind === heroKind
        ? (room.entry.hero.url ?? null)
        : null;
    let hostPhotoUrl =
      text(formData, "hostPhotoRemove") === "on"
        ? null
        : (room.entry?.hostPhotoUrl ?? null);
    try {
      if (heroFile && (heroKind === "image" || heroKind === "video")) {
        const up = await uploadRoomFile({
          organizationId: ctx.resolved.id,
          brandId: ctx.brand.id,
          origin: ctx.origin,
          file: heroFile,
          want: heroKind === "video" ? "video" : "image",
        });
        uploaded.push(up.name);
        heroUrl = up.url;
      }
      if (photoFile) {
        const up = await uploadRoomFile({
          organizationId: ctx.resolved.id,
          brandId: ctx.brand.id,
          origin: ctx.origin,
          file: photoFile,
          want: "image",
        });
        uploaded.push(up.name);
        hostPhotoUrl = up.url;
      }
      const parsed = parseEntryForm(
        formData,
        {
          paidPublicationIds: pubs.paid.map((p) => p.id),
          freePublicationIds: pubs.free.map((p) => p.id),
        },
        { heroUrl, hostPhotoUrl },
        room,
      );
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      const updated = await ctx.api.updateRoom(roomId, parsed.values);
      return { room: updated, values: parsed.values };
    } catch (error) {
      if (uploaded.length)
        await discardRoomFiles(ctx.resolved.id, ctx.brand.id, uploaded);
      throw error;
    }
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { values } = result.value;
  // Settings only: no contact details, no free text people typed.
  await audit(ctx, "rooms.entry.updated", "room", roomId, {
    gate: values.gate,
    layout:
      values.entry.style === "quick"
        ? "quick"
        : values.gateStyle === "OVERLAY"
          ? "overlay"
          : "page",
    landingPage: Boolean(values.entry.landingUrl),
    heroKind: values.entry.hero?.kind ?? null,
    accessPublicationIds: values.accessPublicationIds,
    signupPublicationIds: values.signupPublicationIds,
    uploaded: Boolean(heroFile || photoFile),
  });
  redirect(withMessage(back, "notice", "Entry saved."));
}

/** The Links tab: the room's short link /s/<code>. Blank removes it. */
export async function saveShortCodeAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/links`;
  const ctx = await roomsAction("rooms.write", back);
  const code = text(formData, "shortCode", 40);
  if (code && !SHORT_CODE.test(code))
    redirect(
      withMessage(
        back,
        "error",
        "Short link: 2 to 24 letters, numbers or dashes.",
      ),
    );
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    try {
      return await ctx.api.updateRoom(roomId, { shortCode: code || null });
    } catch (error) {
      if (error instanceof RoomsApiError && error.status === 409)
        throw new RoomsApiError(
          409,
          "form",
          "Another room already uses that short link. Pick another.",
        );
      throw error;
    }
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.shortlink.updated", "room", roomId, {
    shortCode: code || null,
  });
  redirect(
    withMessage(
      back,
      "notice",
      code ? "Short link saved." : "Short link removed.",
    ),
  );
}

/** Upload an MP4 recording for Evergreen to PubCommand's file storage and use it as the room's recording. */
export async function uploadRecordingAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const file = formFile(formData, "recording");
  if (!file)
    redirect(withMessage(back, "error", "Pick an MP4 file to upload."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const upload = await uploadRoomFile({
      organizationId: ctx.resolved.id,
      brandId: ctx.brand.id,
      origin: ctx.origin,
      file,
      want: "video",
    });
    try {
      // The old length belongs to the old recording: staff type the new one in Settings.
      await ctx.api.updateRoom(roomId, {
        recordingUrl: upload.url,
        recordingSeconds: null,
      });
    } catch (error) {
      await discardRoomFiles(ctx.resolved.id, ctx.brand.id, [upload.name]);
      throw error;
    }
    return upload;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.recording.uploaded", "room_file", result.value.name, {
    roomId,
    size: result.value.size,
  });
  redirect(
    withMessage(
      back,
      "notice",
      "Recording uploaded and set for this room. Add its length so Evergreen knows when a showing ends.",
    ),
  );
}

/**
 * Save "Before the show" (live rooms: when it starts, from Calendar or by hand, the countdown look,
 * Go live on its own) or the "Evergreen schedule" (evergreen rooms: recording, schedule, countdown
 * look). Which one comes from the form's `section` (the room's mode when missing): staff can set up
 * another mode before switching to it. Only the form that holds the countdown look and off-air
 * picture (`shared=on`) saves them, so a form for another mode never resets them. A countdown
 * video upload is stored by PubCommand.
 */
export async function saveScheduleAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const videoFile = formFile(formData, "countdownVideoFile");
  const pictureFile = formFile(formData, "offlineImageFile");
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const { mode, switchingTo } = roomModeNow(room);
    const section = text(formData, "section", 20);
    const target =
      section === "evergreen"
        ? "EVERGREEN"
        : section === "live"
          ? "LIVE_CHAT"
          : (switchingTo ?? mode);
    if (target === "COMMUNITY")
      throw new RoomsApiError(
        400,
        "form",
        "Community rooms have no show, so there is nothing to schedule.",
      );
    const shared = section ? text(formData, "shared") === "on" : true;
    const zone = await roomsZone(ctx.resolved.id);
    const uploaded: string[] = [];
    let video =
      text(formData, "countdownVideoRemove") === "on"
        ? null
        : (room.countdownVideoUrl ?? null);
    let picture =
      text(formData, "offlineImageRemove") === "on"
        ? null
        : (room.offlineImageUrl ?? null);
    try {
      if (videoFile) {
        const up = await uploadRoomFile({
          organizationId: ctx.resolved.id,
          brandId: ctx.brand.id,
          origin: ctx.origin,
          file: videoFile,
          want: "video",
        });
        uploaded.push(up.name);
        video = up.url;
      }
      if (pictureFile) {
        const up = await uploadRoomFile({
          organizationId: ctx.resolved.id,
          brandId: ctx.brand.id,
          origin: ctx.origin,
          file: pictureFile,
          want: "image",
        });
        uploaded.push(up.name);
        picture = up.url;
      }
      const offAir = shared
        ? parseOffAir(formData, picture)
        : { ok: true as const, values: {} };
      if (!offAir.ok) throw new RoomsApiError(400, "form", offAir.error);
      if (target === "EVERGREEN") {
        // The organization's zone, or the one this plan was already saved in.
        const zones = [
          zone,
          ...(room.evergreenPlan?.timeZone &&
          room.evergreenPlan.timeZone !== "VIEWER"
            ? [room.evergreenPlan.timeZone]
            : []),
        ];
        const plan = parseEvergreenPlan(formData, localToIso(zone), zones);
        if (!plan.ok) throw new RoomsApiError(400, "form", plan.error);
        const recording = parseRecording(formData);
        if (!recording.ok)
          throw new RoomsApiError(400, "form", recording.error);
        const look = parseCountdownLook(formData, video);
        if (!look.ok) throw new RoomsApiError(400, "form", look.error);
        await ctx.api.updateRoom(roomId, {
          evergreenPlan: plan.values,
          ...recording.values,
          ...(shared ? look.values : {}),
          ...offAir.values,
        });
        const detail: Record<string, string | boolean | null> = {
          plan: plan.values.type,
          countdownStyle: shared ? look.values.countdownStyle : null,
        };
        return { kind: "evergreen" as const, detail };
      }
      // Live: a Calendar start must be one of the brand's events; its time is copied from the event.
      const eventId =
        text(formData, "countdownSource") === "CALENDAR"
          ? text(formData, "calendarEventRef", 64)
          : "";
      const events = eventId
        ? await roomEventOptions(ctx.resolved.id, ctx.brand.id, zone, eventId)
        : [];
      const event = events.find((e) => e.id === eventId);
      if (eventId && !event)
        throw new RoomsApiError(
          400,
          "form",
          "Pick one of this brand's Calendar events.",
        );
      const parsed = parseBeforeShow(
        formData,
        localToIso(zone),
        video,
        event?.startsAt ?? null,
      );
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      const { countdownSource, calendarEventRef, startsAt, autoGoLive } =
        parsed.values;
      await ctx.api.updateRoom(
        roomId,
        shared
          ? { ...parsed.values, ...offAir.values }
          : { countdownSource, calendarEventRef, startsAt, autoGoLive },
      );
      const detail: Record<string, string | boolean | null> = {
        countdownSource: parsed.values.countdownSource,
        calendarEventId: parsed.values.calendarEventRef,
        countdownStyle: parsed.values.countdownStyle,
        autoGoLive: parsed.values.autoGoLive,
      };
      return { kind: "live" as const, detail };
    } catch (error) {
      if (uploaded.length)
        await discardRoomFiles(ctx.resolved.id, ctx.brand.id, uploaded);
      throw error;
    }
  });
  if (!result.ok)
    redirect(withMessage(`${back}#schedule`, "error", result.error));
  await audit(
    ctx,
    result.value.kind === "evergreen"
      ? "rooms.schedule.updated"
      : "rooms.countdown.updated",
    "room",
    roomId,
    {
      ...result.value.detail,
      videoUploaded: Boolean(videoFile),
      pictureUploaded: Boolean(pictureFile),
    },
  );
  redirect(
    withMessage(
      back,
      "notice",
      result.value.kind === "evergreen"
        ? "Evergreen schedule saved."
        : "Before the show saved.",
    ),
  );
}

/** Save the room's Resources cards (add, edit, remove, reorder in one form). */
export async function saveResourcesAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}`;
  const ctx = await roomsAction("rooms.write", back);
  const parsed = parseResources(formData);
  if (!parsed.ok)
    redirect(withMessage(`${back}#resources`, "error", parsed.error));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    await ctx.api.updateRoom(roomId, { resources: parsed.values });
  });
  if (!result.ok)
    redirect(withMessage(`${back}#resources`, "error", result.error));
  await audit(ctx, "rooms.resources.updated", "room", roomId, {
    count: parsed.values.length,
    moved: Boolean(text(formData, "move")),
  });
  redirect(
    withMessage(
      `${back}#resources`,
      "notice",
      text(formData, "move") ? "Resource moved." : "Resources saved.",
    ),
  );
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
  await audit(
    ctx,
    status === "LIVE" ? "rooms.room.went_live" : "rooms.room.went_offline",
    "room",
    roomId,
    { slug: result.value.slug },
  );
  redirect(
    withMessage(
      back,
      "notice",
      status === "LIVE" ? "The room is live." : "The room is offline.",
    ),
  );
}

export async function setRoomModeAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const mode = text(formData, "mode") as RoomMode;
  if (!ROOM_MODES.includes(mode))
    redirect(withMessage(back, "error", "Pick a mode."));
  const result = await attempt(async () => {
    const before = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const room = await ctx.api.setMode(roomId, mode);
    return { before: roomModeNow(before).mode, room };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.room.mode_changed", "room", roomId, {
    from: result.value.before,
    to: mode,
  });
  redirect(
    withMessage(
      back,
      "notice",
      `Switching to ${MODE_LABELS[mode]}: viewers see a 3-2-1 countdown.`,
    ),
  );
}

export async function setSidebarAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const sidebar = text(formData, "sidebar") as (typeof SIDEBARS)[number];
  if (!SIDEBARS.includes(sidebar))
    redirect(withMessage(back, "error", "Pick Chat or Q&A box."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    return ctx.api.updateRoom(roomId, { sidebar });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.room.sidebar_changed", "room", roomId, { sidebar });
  redirect(
    withMessage(
      back,
      "notice",
      sidebar === "CHAT"
        ? "Viewers now see the chat."
        : "Viewers now see the Q&A box.",
    ),
  );
}

// Theme ----------------------------------------------------------------------------------------

/** Where a theme form goes back to: the room's Branding tab, or the theme's page in Themes. */
function themeBack(roomId: string, themeId: string): string {
  return roomId ? `/rooms/${roomId}/theme` : themeId ? `/rooms/themes/${themeId}` : "/rooms/themes";
}

/**
 * Save a theme: from a room's Branding tab (roomId: that room's current theme) or from Live Rooms →
 * Themes (themeId: a theme of this brand). Every room using the theme changes.
 */
export async function saveThemeAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const themeId = text(formData, "themeId", 64);
  const back = themeBack(roomId, themeId);
  const ctx = await roomsAction("rooms.write", back);
  const useBrand = text(formData, "intent") === "brand";
  const uploaded: string[] = [];
  const result = await attempt(async () => {
    const room = roomId ? await brandRoom(ctx.api, roomId, ctx.brand.id) : null;
    const { theme, owned } = room ? await brandTheme(ctx.api, room, ctx.brand.id) : { theme: await ownedTheme(ctx.api, themeId, ctx.brand.id), owned: true };
    let values: Record<string, string>;
    if (useBrand)
      values = {
        ...(await brandThemeDefaults(
          ctx.resolved.id,
          ctx.brand.id,
          ctx.origin,
        )),
        name: theme.name,
      };
    else {
      // Logos are uploads, never typed links: a new file replaces the image, "Remove" clears it,
      // otherwise the saved image stays (read from the theme, not from the form). The background
      // picture may also be a typed https link (read from the form).
      const images: Record<string, string> = {};
      for (const field of THEME_FIELDS.filter((f) => f.kind === "image")) {
        const file = formFile(formData, `${field.key}File`);
        if (file) {
          const upload = await uploadRoomFile({
            organizationId: ctx.resolved.id,
            brandId: ctx.brand.id,
            origin: ctx.origin,
            file,
            want: "image",
          });
          images[field.key] = upload.url;
          uploaded.push(upload.name);
        } else if (text(formData, `${field.key}Remove`) === "on")
          images[field.key] = "";
        else if (field.link) images[field.key] = text(formData, field.key, 2000);
        else
          images[field.key] = String(
            (theme as unknown as Record<string, unknown>)[field.key] ?? "",
          );
      }
      const parsed = parseThemeForm({
        get: (key: string) => (key in images ? images[key] : formData.get(key)),
      });
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      values = parsed.values;
    }
    const body = { ...themeApiBody(values), ownerRef: ctx.brand.id };
    if (owned) {
      await ctx.api.updateTheme(theme.id, body);
      return { themeId: theme.id, uploaded };
    }
    // A theme no brand owns may be shared with other brands' rooms: give this room its own copy.
    const copy = await ctx.api.createTheme({ ...body, ...sharedParts(brandShared(await brandThemes(ctx.api, ctx.brand.id))) });
    await ctx.api.updateRoom(room!.id, { themeId: copy.id });
    return { themeId: copy.id, uploaded };
  });
  if (!result.ok) {
    // Files uploaded before a later step failed are not used by any theme.
    await discardRoomFiles(ctx.resolved.id, ctx.brand.id, uploaded);
    redirect(withMessage(back, "error", result.error));
  }
  await audit(
    ctx,
    useBrand ? "rooms.theme.reset_to_brand" : "rooms.theme.updated",
    "room_theme",
    result.value.themeId,
    { roomId: roomId || null, uploadedFiles: result.value.uploaded },
  );
  redirect(
    withMessage(
      back,
      "notice",
      useBrand
        ? "Theme reset to the brand's look. Open rooms repaint without a reload."
        : "Theme saved. Open rooms using it repaint without a reload.",
    ),
  );
}

/** Live Rooms → Themes → New theme: a theme in the brand's look, with the brand's top bar and chat rules. */
export async function createThemeAction(formData: FormData) {
  const back = "/rooms/themes";
  const ctx = await roomsAction("rooms.write", back);
  const name = text(formData, "name", 120);
  if (!name) redirect(withMessage(back, "error", "Give the theme a name."));
  const result = await attempt(async () => {
    const look = await brandThemeDefaults(ctx.resolved.id, ctx.brand.id, ctx.origin);
    const shared = brandShared(await brandThemes(ctx.api, ctx.brand.id));
    return ctx.api.createTheme({ ...themeApiBody({ ...look, name }), ownerRef: ctx.brand.id, ...sharedParts(shared) });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.theme.created", "room_theme", result.value.id, { name });
  redirect(withMessage(`/rooms/themes/${result.value.id}`, "notice", `Theme "${name}" made in ${ctx.brand.name}'s look. Change it here, then pick it in a room's Settings.`));
}

/** Live Rooms → Themes → Duplicate: a copy of the look under a new name (the brand's top bar and chat rules come along). */
export async function duplicateThemeAction(formData: FormData) {
  const back = "/rooms/themes";
  const ctx = await roomsAction("rooms.write", back);
  const themeId = text(formData, "themeId", 64);
  const result = await attempt(async () => {
    const source = await ownedTheme(ctx.api, themeId, ctx.brand.id);
    const name = (text(formData, "name", 120) || `${source.name} copy`).slice(0, 120);
    const shared = brandShared(await brandThemes(ctx.api, ctx.brand.id));
    const copy = await ctx.api.createTheme({ ...themeCopyBody({ ...source, name }, ctx.brand.id), ...sharedParts(shared) });
    return { source, copy };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { source, copy } = result.value;
  await audit(ctx, "rooms.theme.duplicated", "room_theme", copy.id, { from: source.id, name: copy.name });
  redirect(withMessage(back, "notice", `Made "${copy.name}", a copy of "${source.name}".`));
}

/** Live Rooms → Themes → Rename. */
export async function renameThemeAction(formData: FormData) {
  const back = "/rooms/themes";
  const ctx = await roomsAction("rooms.write", back);
  const themeId = text(formData, "themeId", 64);
  const name = text(formData, "name", 120);
  if (!name) redirect(withMessage(back, "error", "Give the theme a name."));
  const result = await attempt(async () => {
    const theme = await ownedTheme(ctx.api, themeId, ctx.brand.id);
    await ctx.api.updateTheme(theme.id, { name });
    return theme;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.theme.renamed", "room_theme", themeId, { from: result.value.name, name });
  redirect(withMessage(back, "notice", `Renamed to "${name}".`));
}

/** Live Rooms → Themes → Delete: only a theme no room uses. */
export async function deleteThemeAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const back = "/rooms/themes";
  const ctx = await roomsAction("rooms.write", back);
  const themeId = text(formData, "themeId", 64);
  const result = await attempt(async () => {
    const theme = await ownedTheme(ctx.api, themeId, ctx.brand.id);
    const used = themeUsage(await ctx.api.listRooms(ctx.brand.id)).get(theme.id) ?? 0;
    if (used > 0)
      throw new RoomsApiError(
        409,
        "theme_in_use",
        `${used === 1 ? "A room uses" : `${used} rooms use`} "${theme.name}". Pick another theme for ${used === 1 ? "it" : "them"} in the room's Settings first.`,
      );
    try {
      await ctx.api.deleteTheme(theme.id);
    } catch (error) {
      if (error instanceof RoomsApiError && (error.status === 405 || (error.status === 404 && error.code !== "not_found")))
        throw new RoomsApiError(error.status, "older", "Deleting themes needs the latest Webinar Rooms update.");
      if (error instanceof RoomsApiError && error.status === 409) throw new RoomsApiError(409, "theme_in_use", "A room still uses this theme. Pick another theme for it first.");
      throw error;
    }
    return theme;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.theme.deleted", "room_theme", themeId, { name: result.value.name });
  redirect(withMessage(back, "notice", `Deleted "${result.value.name}".`));
}

// Streams --------------------------------------------------------------------------------------

export async function saveStreamAction(formData: FormData) {
  const streamId = text(formData, "streamId", 64);
  const back = "/rooms/streams";
  const ctx = await roomsAction("rooms.manage", back);
  const result = await attempt(async () => {
    const pubs = await roomPublications(ctx.resolved.id, ctx.brand.id);
    const parsed = parseStreamForm(
      formData,
      pubs.all.map((p) => p.id),
    );
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (streamId) {
      await brandStream(ctx.api, streamId, ctx.brand.id);
      return {
        stream: await ctx.api.updateStream(streamId, parsed.values),
        created: false,
      };
    }
    return {
      stream: await ctx.api.createStream({
        ...parsed.values,
        brandRef: ctx.brand.id,
      }),
      created: true,
    };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { stream, created } = result.value;
  await audit(
    ctx,
    created ? "rooms.stream.created" : "rooms.stream.updated",
    "room_stream",
    stream.id,
    { publicationId: stream.publicationRef },
  );
  redirect(
    withMessage(back, "notice", created ? "Stream added." : "Stream saved."),
  );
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
  await audit(ctx, "rooms.stream.deleted", "room_stream", streamId, {
    publicationId: result.value.publicationRef,
  });
  redirect(withMessage(back, "notice", "Stream deleted."));
}

// Calls-to-action ------------------------------------------------------------------------------

/** "?folder=…" for a page's folder view (all, none or an id-shaped value; the page re-checks it). */
function viewQuery(formData: FormData): string {
  const view = text(formData, "view", 64);
  return view && view !== "all" && /^[A-Za-z0-9_-]+$/.test(view)
    ? `?folder=${view}`
    : "";
}

/** The CTA's folder must be one of this room's folders (Webinar Rooms' folder routes are not room-scoped). */
function checkFolder(folderId: string | null, folders: { id: string }[]) {
  if (folderId && !folders.some((f) => f.id === folderId))
    throw new RoomsApiError(400, "form", "That folder is not in this room.");
}

export async function saveCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
  const editBack = `/rooms/${roomId}/ctas?edit=${ctaId || "new"}`;
  const ctx = await roomsAction("rooms.write", back);
  const imageFile = formFile(formData, "imageFile");
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const before = ctaId ? room.ctas?.find((c) => c.id === ctaId) : undefined;
    if (ctaId && !before)
      throw new RoomsApiError(
        400,
        "form",
        "That call-to-action is not in this room.",
      );
    // The picture: a new upload, the one already stored, or none (Remove ticked).
    let uploaded: { name: string; url: string } | null = null;
    let image =
      text(formData, "imageRemove") === "on"
        ? null
        : (before?.style?.image?.url ?? null);
    // Only kinds with a picture (Button, Pop-up) store one.
    const kindRaw = text(formData, "kind", 20);
    const kindHasImage =
      (CTA_KINDS as readonly string[]).includes(kindRaw) &&
      CTA_KIND_FIELDS[kindRaw as CtaKind].image;
    if (imageFile && kindHasImage) {
      uploaded = await uploadRoomFile({
        organizationId: ctx.resolved.id,
        brandId: ctx.brand.id,
        origin: ctx.origin,
        file: imageFile,
        want: "image",
      });
      image = uploaded.url;
    }
    try {
      const parsed = parseCtaForm(
        formData,
        localToIso(await roomsZone(ctx.resolved.id)),
        image,
      );
      if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
      const { folders } = await roomCtas(ctx.api, room);
      checkFolder(parsed.values.folderId, folders);
      if (before)
        return {
          cta: await ctx.api.updateCta(before.id, parsed.values),
          created: false,
          image: Boolean(uploaded),
        };
      return {
        cta: await ctx.api.createCta(roomId, {
          ...parsed.values,
          sortOrder: room.ctas?.length ?? 0,
        }),
        created: true,
        image: Boolean(uploaded),
      };
    } catch (error) {
      if (uploaded)
        await discardRoomFiles(ctx.resolved.id, ctx.brand.id, [uploaded.name]);
      throw error;
    }
  });
  if (!result.ok) redirect(withMessage(editBack, "error", result.error));
  const { cta, created } = result.value;
  await audit(
    ctx,
    created ? "rooms.cta.created" : "rooms.cta.updated",
    "room_cta",
    cta.id,
    {
      roomId,
      kind: cta.kind,
      trigger: cta.trigger,
      folderId: cta.folderId ?? null,
      imageUploaded: result.value.image,
      countdown: Boolean(cta.countdownEndsAt),
    },
  );
  redirect(
    withMessage(
      back,
      "notice",
      created ? "Call-to-action added." : "Call-to-action saved.",
    ),
  );
}

/** Make a copy of a call-to-action (off, in the same folder) to change into a new one. */
export async function copyCtaAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const ctaId = text(formData, "ctaId", 64);
  const back = `/rooms/${roomId}/ctas${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const c = room.ctas?.find((x) => x.id === ctaId);
    if (!c)
      throw new RoomsApiError(
        400,
        "form",
        "That call-to-action is not in this room.",
      );
    const copy = await ctx.api.createCta(roomId, {
      kind: c.kind,
      name: `${c.name} (copy)`.slice(0, 120),
      headline: c.headline,
      body: c.body,
      buttonText: c.buttonText,
      buttonUrl: c.buttonUrl,
      countdownEndsAt: c.countdownEndsAt,
      trigger: c.trigger,
      triggerMinute: c.triggerMinute,
      triggerAt: c.triggerAt,
      colorBg: c.colorBg ?? null,
      colorText: c.colorText ?? null,
      colorButton: c.colorButton ?? null,
      colorButtonText: c.colorButtonText ?? null,
      folderId: c.folderId ?? null,
      style: c.style ?? null,
      sortOrder: room.ctas?.length ?? 0,
    });
    // A timed copy starts switched off, so it doesn't fire at the same moment as the original.
    if (copy.trigger !== "MANUAL") await ctx.api.showCta(copy.id, false);
    return copy;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta.created", "room_cta", result.value.id, {
    roomId,
    kind: result.value.kind,
    copiedFrom: ctaId,
  });
  const off =
    result.value.trigger !== "MANUAL"
      ? " It is switched off until you switch it on in Live controls."
      : "";
  redirect(
    withMessage(back, "notice", `Copied as "${result.value.name}".${off}`),
  );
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
    if (!room.ctas?.some((c) => c.id === ctaId))
      throw new RoomsApiError(
        400,
        "form",
        "That call-to-action is not in this room.",
      );
    const { folders } = await roomCtas(ctx.api, room);
    checkFolder(folderId, folders);
    return {
      cta: await ctx.api.updateCta(ctaId, { folderId }),
      folder: folders.find((f) => f.id === folderId)?.name ?? null,
    };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta.moved", "room_cta", ctaId, { roomId, folderId });
  redirect(
    withMessage(
      back,
      "notice",
      result.value.folder
        ? `Moved to "${result.value.folder}".`
        : "Moved to No folder.",
    ),
  );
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
    if (!cta)
      throw new RoomsApiError(
        400,
        "form",
        "That call-to-action is not in this room.",
      );
    await ctx.api.deleteCta(ctaId);
    return { kind: cta.kind };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta.deleted", "room_cta", ctaId, {
    roomId,
    kind: result.value.kind,
  });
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
      return {
        folder: await ctx.api.updateCtaFolder(folderId, parsed.values),
        created: false,
      };
    }
    return {
      folder: await ctx.api.createCtaFolder(roomId, {
        sortOrder: folders.length,
        ...parsed.values,
      }),
      created: true,
    };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { folder, created } = result.value;
  await audit(
    ctx,
    created ? "rooms.cta_folder.created" : "rooms.cta_folder.updated",
    "room_cta_folder",
    folder.id,
    { roomId },
  );
  redirect(
    withMessage(
      created ? `/rooms/${roomId}/ctas?folder=${folder.id}` : back,
      "notice",
      created ? `Folder "${folder.name}" added.` : "Folder saved.",
    ),
  );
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
    const folder = (await ctx.api.listCtas(roomId)).folders.find(
      (f) => f.id === folderId,
    );
    if (!folder)
      throw new RoomsApiError(400, "form", "That folder is not in this room.");
    await ctx.api.deleteCtaFolder(folderId);
    return folder;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.cta_folder.deleted", "room_cta_folder", folderId, {
    roomId,
  });
  redirect(
    withMessage(
      back,
      "notice",
      `Folder "${result.value.name}" deleted. Its calls-to-action are now in No folder.`,
    ),
  );
}

/**
 * Fire (show) or hide calls-to-action for everyone in the room now: one (a card's own button,
 * `single` = "<id>:yes|no"), the ticked ones (`ctaIds` + `show`), or a whole folder (`folderId` + `show`).
 */
export async function showCtasAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live${viewQuery(formData)}`;
  const ctx = await roomsAction("rooms.live", back);
  if (text(formData, "hideAll") === "yes") {
    const all = await attempt(async () => {
      const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
      const on = (room.ctas ?? []).filter(ctaOnAir).map((c) => c.id);
      await ctx.api.showCtas(roomId, { show: false, all: true });
      return on;
    });
    if (!all.ok) redirect(withMessage(back, "error", all.error));
    for (const id of all.value)
      await audit(ctx, "rooms.cta.hidden", "room_cta", id, {
        roomId,
        together: all.value.length,
        all: true,
      });
    redirect(withMessage(back, "notice", "Every call-to-action is hidden."));
  }
  const single = /^([A-Za-z0-9_-]{1,64}):(yes|no)$/.exec(
    text(formData, "single", 80),
  );
  // "Fire whole folder" sends folderShow; the page always carries the open folder's id.
  const wholeFolder = !single && text(formData, "folderShow") === "yes";
  const show = single
    ? single[2] === "yes"
    : wholeFolder || text(formData, "show") === "yes";
  const folderId = wholeFolder ? text(formData, "folderId", 64) : "";
  const picked = single
    ? [single[1]]
    : [
        ...new Set(
          formData
            .getAll("ctaIds")
            .filter((v): v is string => typeof v === "string"),
        ),
      ].slice(0, 100);
  if (!folderId && picked.length === 0)
    redirect(
      withMessage(back, "error", "Tick at least one call-to-action first."),
    );
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const inRoom = new Set((room.ctas ?? []).map((c) => c.id));
    if (folderId) {
      const folder = (await ctx.api.listCtas(roomId)).folders.find(
        (f) => f.id === folderId,
      );
      if (!folder)
        throw new RoomsApiError(
          400,
          "form",
          "That folder is not in this room.",
        );
      await ctx.api.showCtas(roomId, { show, folderId });
      // Audit the folder's CTAs as this page knew them (the answer may list the whole room).
      return {
        ids: (room.ctas ?? [])
          .filter((c) => c.folderId === folderId)
          .map((c) => c.id),
        label: `Folder "${folder.name}"`,
      };
    }
    if (picked.some((id) => !inRoom.has(id)))
      throw new RoomsApiError(
        400,
        "form",
        "That call-to-action is not in this room.",
      );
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
    await audit(
      ctx,
      show ? "rooms.cta.fired" : "rooms.cta.hidden",
      "room_cta",
      id,
      { roomId, together: result.value.ids.length, folderId: folderId || null },
    );
  }
  redirect(
    withMessage(
      back,
      "notice",
      `${result.value.label} ${show ? "on screen" : "hidden"}.`,
    ),
  );
}

// Private questions ----------------------------------------------------------------------------

export async function questionStatusAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const questionId = text(formData, "questionId", 64);
  const status = text(formData, "status");
  const back = `/rooms/${roomId}/live`;
  if (status === "ARCHIVED") await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.live", back);
  if (status !== "NEW" && status !== "ANSWERED" && status !== "ARCHIVED")
    redirect(withMessage(back, "error", "Pick what to do with the question."));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    // Only the list the question is in now (the page sends it), to stay under Webinar Rooms' 500-row page.
    const from = text(formData, "from");
    const questions = await ctx.api.listQuestions(
      roomId,
      from === "NEW" || from === "ANSWERED" || from === "ARCHIVED"
        ? from
        : undefined,
    );
    if (!questions.some((q) => q.id === questionId))
      throw new RoomsApiError(
        400,
        "form",
        "That question is not in this room.",
      );
    return { question: await ctx.api.updateQuestion(questionId, { status }) };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  // The question text stays out of the audit row: it is a viewer's private message.
  await audit(
    ctx,
    `rooms.question.${status.toLowerCase()}`,
    "room_question",
    questionId,
    { roomId },
  );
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
    // Bot ticks are sent only when the form showed them (Webinar Rooms with bots), and only this brand's bots.
    let botIds: string[] | undefined;
    if (text(formData, "botsShown") === "yes") {
      const bots = (await unlessOlder(ctx.api.listBots(ctx.brand.id))) ?? [];
      const picked = parseChannelBots(formData, bots.map((b) => b.id));
      if (!picked.ok) throw new RoomsApiError(400, "form", picked.error);
      botIds = picked.values;
    }
    const values = botIds ? { ...parsed.values, botIds } : parsed.values;
    if (channelId) {
      // Channel ids are checked against this room's channels: Webinar Rooms' channel routes are not room-scoped.
      if (!(await ctx.api.listChannels(roomId)).some((c) => c.id === channelId))
        throw new RoomsApiError(
          400,
          "form",
          "That channel is not in this room.",
        );
      return {
        channel: await ctx.api.updateChannel(channelId, values),
        created: false,
      };
    }
    return {
      channel: await ctx.api.createChannel(roomId, values),
      created: true,
    };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { channel, created } = result.value;
  await audit(
    ctx,
    created ? "rooms.channel.created" : "rooms.channel.updated",
    "room_channel",
    channel.id,
    { roomId, staffOnly: channel.staffOnly, botCount: channel.botIds?.length ?? null },
  );
  redirect(
    withMessage(
      back,
      "notice",
      created ? `Channel "${channel.name}" added.` : "Channel saved.",
    ),
  );
}

export async function deleteChannelAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const roomId = text(formData, "roomId", 64);
  const channelId = text(formData, "channelId", 64);
  const back = `/rooms/${roomId}/chat`;
  const ctx = await roomsAction("rooms.write", back);
  if (text(formData, "confirm") !== "on")
    redirect(
      withMessage(
        back,
        "error",
        'Tick "Delete its messages too" to delete a channel.',
      ),
    );
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const channel = (await ctx.api.listChannels(roomId)).find(
      (c) => c.id === channelId,
    );
    if (!channel)
      throw new RoomsApiError(400, "form", "That channel is not in this room.");
    await ctx.api.deleteChannel(channelId);
    return channel;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.channel.deleted", "room_channel", channelId, {
    roomId,
  });
  redirect(
    withMessage(
      back,
      "notice",
      `Channel "${result.value.name}" and its messages deleted.`,
    ),
  );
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
    if (!(await ctx.api.listMessages(roomId)).some((m) => m.id === messageId))
      throw new RoomsApiError(
        400,
        "form",
        "That message is not in this room's recent chat.",
      );
    await ctx.api.setMessageHidden(messageId, hidden);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  // The message text and the viewer's name stay out of the audit row.
  await audit(
    ctx,
    hidden ? "rooms.message.hidden" : "rooms.message.restored",
    "room_message",
    messageId,
    { roomId },
  );
  redirect(
    withMessage(
      back,
      "notice",
      hidden ? "Message hidden for everyone." : "Message restored.",
    ),
  );
}

/** Post in the room's chat as the host (staff-only channels included). */
export async function hostPostAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/live`;
  const ctx = await roomsAction("rooms.live", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const channels = await ctx.api.listChannels(roomId);
    const parsed = parseHostPost(
      formData,
      channels.map((c) => c.id),
    );
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    return ctx.api.postMessage(roomId, parsed.values);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.message.posted", "room_message", result.value.id, {
    roomId,
    channelId: result.value.channelId,
  });
  redirect(withMessage(back, "notice", "Posted."));
}

/** Replace the evergreen chat script (the messages shown at set seconds of the recording). */
export async function saveScriptAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/chat`;
  const raw = formData.get("script");
  const parsed = parseScript(
    typeof raw === "string" ? raw.slice(0, 1_500_000) : "",
  );
  // Clearing the script removes every scripted message: it needs the delete gate and a ticked box.
  if (parsed.ok && parsed.values.length === 0)
    await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (parsed.values.length === 0 && text(formData, "confirmClear") !== "on") {
      const saved = await ctx.api.getScript(roomId);
      if (saved.length)
        throw new RoomsApiError(
          400,
          "form",
          'The script is empty. Tick "Clear the whole script" to remove every scripted message.',
        );
    }
    return ctx.api.putScript(roomId, parsed.values);
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.script.replaced", "room", roomId, {
    count: result.value.count,
  });
  redirect(
    withMessage(
      back,
      "notice",
      `Chat script saved: ${result.value.count} message${result.value.count === 1 ? "" : "s"}.`,
    ),
  );
}

// Top bar --------------------------------------------------------------------------------------

/** Branding → Top bar: the brand's header links, saved on every theme of the brand. */
export async function saveBrandTopBarAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `${themeBack(roomId, text(formData, "themeId", 64))}#top-bar`;
  const ctx = await roomsAction("rooms.write", back);
  const parsed = parseTopBar(formData);
  if (!parsed.ok) redirect(withMessage(back, "error", parsed.error));
  const result = await attempt(async () => {
    if (roomId) await brandRoom(ctx.api, roomId, ctx.brand.id);
    return saveBrandShared(ctx.api, ctx.brand.id, { topBar: topBarApiBody(parsed.values) });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.top_bar.updated", "room_theme", ctx.brand.id, {
    scope: "brand",
    links: parsed.values.links.length,
    menuItems: parsed.values.links.reduce((n, l) => n + l.children.length, 0),
    button: Boolean(parsed.values.button),
    profileMenu: parsed.values.profileMenu,
    themes: result.value,
    moved: Boolean(text(formData, "tbMove")),
  });
  redirect(withMessage(back, "notice", text(formData, "tbMove") ? "Link moved." : `Top bar saved for ${ctx.brand.name}'s rooms.`));
}

/** Room Settings → Top bar: the brand's links, the room's own, or none. */
export async function saveRoomTopBarAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}#top-bar`;
  const ctx = await roomsAction("rooms.write", back);
  const mode = topBarModeOf(text(formData, "topBarMode"));
  // The room's own links are read only when it uses them; otherwise they stay saved for later.
  const parsed = mode === "own" ? parseTopBar(formData) : null;
  if (parsed && !parsed.ok) redirect(withMessage(back, "error", parsed.error));
  const own = parsed?.ok ? parsed.values : null;
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    await ctx.api.updateRoom(roomId, { topBarMode: TOP_BAR_MODE_API[mode], ...(own ? { topBar: topBarApiBody(own, { profileMenu: false }) } : {}) });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.top_bar.updated", "room", roomId, {
    scope: "room",
    mode,
    links: own?.links.length ?? null,
    button: own ? Boolean(own.button) : null,
    moved: Boolean(text(formData, "tbMove")),
  });
  redirect(withMessage(back, "notice", text(formData, "tbMove") ? "Link moved." : "Top bar saved."));
}

// Chat rules -----------------------------------------------------------------------------------

/** Live Rooms → Chat rules: the brand's moderation and viewer profile rules, on every theme of the brand. */
export async function saveBrandChatRulesAction(formData: FormData) {
  const back = "/rooms/chat-rules";
  const ctx = await roomsAction("rooms.write", back);
  const parsed = parseChatRules(formData, { siteDomain: roomsSiteDomain(await brandRoomsOrigin(ctx.api, ctx.brand.id)) });
  if (!parsed.ok) redirect(withMessage(back, "error", parsed.error));
  const result = await attempt(() => saveBrandShared(ctx.api, ctx.brand.id, { chatRules: parsed.values }));
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  if (result.value === 0) redirect(withMessage(back, "error", "Add a room first: chat rules are saved with the brand's rooms."));
  await audit(ctx, "rooms.chat_rules.updated", "room_theme", ctx.brand.id, { scope: "brand", themes: result.value, ...chatRulesAudit(parsed.values) });
  redirect(withMessage(back, "notice", `Chat rules saved for ${ctx.brand.name}'s rooms.`));
}

/** Chat tab → Chat rules for this room only: the parts set here override the brand's. */
export async function saveRoomChatRulesAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/chat#chat-rules`;
  const ctx = await roomsAction("rooms.write", back);
  const parsed = parseChatRules(formData, { partial: true });
  if (!parsed.ok) redirect(withMessage(back, "error", parsed.error));
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    await ctx.api.updateRoom(roomId, { chatRules: parsed.values });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const overrides = Object.keys(parsed.values).length;
  const { blockedWords: _standard, ...settings } = chatRulesAudit(parsed.values);
  await audit(ctx, "rooms.chat_rules.updated", "room", roomId, { scope: "room", overrides, ...settings });
  redirect(withMessage(back, "notice", overrides ? `This room's chat rules saved (${overrides} changed from the brand's).` : "This room now follows the brand's chat rules."));
}

// Event chats ----------------------------------------------------------------------------------

/** Chat tab → Event chats (Live + chat rooms only). */
export async function saveEventChatsAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/chat#event-chats`;
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const room = await brandRoom(ctx.api, roomId, ctx.brand.id);
    const now = roomModeNow(room);
    if (!MODE_HAS_EVENT_CHATS[now.switchingTo ?? now.mode])
      throw new RoomsApiError(400, "form", "Event chats are for Live + chat rooms only.");
    const community = (await ctx.api.listRooms(ctx.brand.id)).filter((r) => r.mode === "COMMUNITY" && r.id !== roomId).map((r) => r.id);
    const parsed = parseEventChats(formData, community);
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    await ctx.api.updateRoom(roomId, { eventChats: eventChatsApiBody(parsed.values) });
    return parsed.values;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const e = result.value;
  await audit(ctx, "rooms.event_chats.updated", "room", roomId, {
    perEvent: e.perEvent,
    after: e.after,
    communityRoomId: e.communityRoomId,
    removeAfterDays: e.removeAfterDays,
    closeOnEnd: e.closeOnEnd,
    signedUpOnly: e.signedUpOnly,
  });
  redirect(withMessage(back, "notice", e.perEvent ? "Event chats saved: each event gets its own chat." : "Event chats saved (off: the room keeps one chat)."));
}

const EVENT_ACTION_DONE: Record<EventChatAction, string> = { keep: "kept", close: "closed", reopen: "reopened", remove: "removed" };

/** Keep, close, reopen or remove one event chat of the room. */
export async function eventChatAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const channelId = text(formData, "channelId", 64);
  const action = text(formData, "eventAction") as EventChatAction;
  const back = `/rooms/${roomId}/chat#event-chats`;
  if (!EVENT_CHAT_ACTIONS.includes(action)) redirect(withMessage(back, "error", "Pick what to do with the chat."));
  if (action === "remove") await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    // Channel routes are not room-scoped: the chat must be one of this room's event chats.
    const chat = (await ctx.api.listEventChats(roomId)).find((c) => c.id === channelId);
    if (!chat) throw new RoomsApiError(400, "form", "That event chat is not in this room.");
    await ctx.api.updateChannel(channelId, { eventAction: action });
    return chat;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, `rooms.event_chat.${EVENT_ACTION_DONE[action]}`, "room_channel", channelId, { roomId, from: result.value.status });
  redirect(withMessage(back, "notice", `"${result.value.name}" ${EVENT_ACTION_DONE[action]}.`));
}

// Bots -----------------------------------------------------------------------------------------

/** What the Bots page shows after "Add bot": the key once (never in a link, log or audit row). */
export type BotState = { ok: true; name: string; key: string; /** "Use with AI agents" was ticked: whether the key was stored. */ agents?: "saved" | "failed" } | { ok: false; error: string } | null;

export async function createBotAction(_previous: BotState, formData: FormData): Promise<BotState> {
  const ctx = await roomsAction("rooms.manage", "/rooms/bots");
  const parsed = parseBotForm(formData);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const picture = formFile(formData, "avatarFile");
  const uploaded: string[] = [];
  const result = await attempt(async () => {
    let avatarUrl: string | undefined;
    if (picture) {
      const upload = await uploadRoomFile({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, origin: ctx.origin, file: picture, want: "image" });
      uploaded.push(upload.name);
      avatarUrl = upload.url;
    }
    return ctx.api.createBot({ brandRef: ctx.brand.id, name: parsed.values.name, ...(avatarUrl ? { avatarUrl } : {}) });
  });
  if (!result.ok) {
    await discardRoomFiles(ctx.resolved.id, ctx.brand.id, uploaded);
    return { ok: false, error: result.error };
  }
  const { bot, key } = result.value;
  await audit(ctx, "rooms.bot.created", "room_bot", bot.id, { picture: Boolean(bot.avatarUrl) });
  // "Use with AI agents": store the new key (encrypted) as the brand's agent bot key (bot-key.ts).
  if (formData.get("forAgents") === "on") {
    const agents = await saveBotKey({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, botId: bot.id, key, actorId: ctx.actorId }).then(
      () => "saved" as const,
      () => "failed" as const,
    );
    if (agents === "saved") await audit(ctx, "rooms.bot.agent_key_saved", "room_bot", bot.id, {});
    return { ok: true, name: bot.name, key, agents };
  }
  return { ok: true, name: bot.name, key };
}

export async function deleteBotAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const botId = text(formData, "botId", 64);
  const back = "/rooms/bots";
  const ctx = await roomsAction("rooms.manage", back);
  const result = await attempt(async () => {
    const bot = (await ctx.api.listBots(ctx.brand.id)).find((b) => b.id === botId);
    if (!bot) throw new RoomsApiError(404, "not_found", "That bot is not in this brand.");
    await ctx.api.deleteBot(botId);
    return bot;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  // Its key no longer works, so a stored agent key for it goes too.
  await removeBotKey(ctx.resolved.id, ctx.brand.id, botId);
  await audit(ctx, "rooms.bot.deleted", "room_bot", botId, {});
  redirect(withMessage(back, "notice", `Bot "${result.value.name}" deleted. Its key no longer works.`));
}
