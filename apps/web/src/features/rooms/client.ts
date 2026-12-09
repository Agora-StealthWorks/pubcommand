/**
 * Client for the Webinar Rooms admin API (`/live/api/admin/*` on the standalone Rooms app; every Rooms path is under /live).
 * Configured by ROOMS_API_URL and ROOMS_API_TOKEN (DEPLOY.md); ROOMS_PUBLIC_URL is the viewer
 * address (defaults to ROOMS_API_URL). Every call sends `x-actor` so the Rooms audit trail names
 * the PubCommand user. Rooms stores no names of brands or publications: only their ids.
 */

import type { ChatRules, CtaStyle, EntrySettings, EventChatAction, EventChats, EventChatStatus, TopBar } from "../../../../../modules/rooms/rooms";

export type RoomsConfig = { baseUrl: string; publicUrl: string; token: string };

export function roomsConfig(env: Record<string, string | undefined> = process.env): RoomsConfig | null {
  const baseUrl = (env.ROOMS_API_URL ?? "").trim().replace(/\/+$/, "");
  const token = (env.ROOMS_API_TOKEN ?? "").trim();
  if (!/^https?:\/\//i.test(baseUrl) || token.length < 16) return null;
  const publicUrl = (env.ROOMS_PUBLIC_URL ?? "").trim().replace(/\/+$/, "") || baseUrl;
  return { baseUrl, publicUrl, token };
}

export type RoomMode = "COMMUNITY" | "LIVE_CHAT" | "LIVE_ONLY" | "EVERGREEN";

export type RemoteTheme = {
  id: string;
  ownerRef: string | null;
  name: string;
  logoUrl: string | null;
  logoLightUrl: string | null;
  iconUrl: string | null;
  /** Logo height in the room header, px (24–160). Missing on Webinar Rooms builds before it existed. */
  logoHeight?: number;
  colorPrimary: string;
  colorPanel: string;
  colorDeep: string;
  colorAccent: string;
  colorAccentOnLight: string;
  colorSurface: string;
  colorText: string;
  colorTextMuted: string;
  colorInk: string;
  colorLive: string;
  /** Page background picture (https link or /path). Missing on Webinar Rooms builds before it. */
  backgroundImageUrl?: string | null;
  /** 0–95: how much of the page colour covers the picture. */
  backgroundOverlay?: number;
  /** The picture stays put while the page scrolls. */
  backgroundFixed?: boolean;
  fontDisplay: string;
  fontEditorial: string;
  fontBody: string;
  disclosure: string;
  /** The brand's header links (Branding → Top bar). Missing on Webinar Rooms builds before it. */
  topBar?: Partial<TopBar> | null;
  /** The brand's chat rules (Live Rooms → Chat rules). Missing parts use the defaults. */
  chatRules?: Partial<ChatRules> | null;
  updatedAt: string;
};

export type RemoteStream = {
  id: string;
  brandRef: string;
  publicationRef: string | null;
  name: string;
  ivsChannelArn: string | null;
  playbackUrl: string | null;
  ingestServer: string | null;
  chatRoomArn: string | null;
  modChatRoomArn: string | null;
  _count?: { rooms: number };
};

export type RemoteCta = {
  id: string;
  roomId: string;
  kind: "BUTTON" | "BANNER" | "POPUP" | "PINNED" | "HIGHLIGHT";
  name: string;
  headline: string;
  body: string;
  buttonText: string;
  buttonUrl: string;
  countdownEndsAt: string | null;
  trigger: "MANUAL" | "AT_MINUTE" | "AT_TIME" | "WATCHED_MINUTES";
  triggerMinute: number | null;
  triggerAt: string | null;
  /** Offer colors (#rrggbb); null = the room theme's colors. */
  colorBg?: string | null;
  colorText?: string | null;
  colorButton?: string | null;
  colorButtonText?: string | null;
  /** Its folder in the room; null = "No folder". Missing on Webinar Rooms builds before folders. */
  folderId?: string | null;
  /** Box, button and small-print look (partial is fine); null = the defaults. */
  style?: RemoteCtaStyle | null;
  clicks?: number;
  showing: boolean;
  hidden: boolean;
  sortOrder: number;
};

/** A CTA's look (see CtaStyle in modules/rooms/rooms.ts); only the parts its kind uses. */
export type RemoteCtaStyle = CtaStyle;

export type RemoteRegistration = {
  id: string;
  memberId: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  smsConsentAt: string | null;
  answer: string | null;
  source: string | null;
  sessionStartsAt: string | null;
  timeZone: string | null;
  joinedAt: string | null;
  watchedSeconds: number | null;
  joinLink: string;
};

export type RegistrationInput = {
  firstName: string;
  lastName?: string;
  email: string;
  phone?: string;
  smsConsent?: boolean;
  answer?: string;
  session?: string;
  timeZone?: string;
  source?: string;
  ip?: string;
};

export type EvergreenPlan = {
  type: "JIT" | "WEEKLY" | "ONCE";
  everyMinutes?: number;
  minWaitMinutes?: number;
  activeFrom?: string;
  activeTo?: string;
  days?: number[];
  times?: string[];
  onceAt?: string;
  timeZone: string;
  choices?: number;
  watchNow?: boolean;
  lateJoinMinutes?: number;
  blackoutDates?: string[];
  afterEnd?: { kind: "END" } | { kind: "REPLAY"; hours: number } | { kind: "REDIRECT"; url: string } | { kind: "NEXT" };
};

export type RemoteCtaFolder = { id: string; name: string; sortOrder: number };

export type RemoteRoom = {
  id: string;
  brandRef: string;
  themeId: string;
  streamId: string | null;
  slug: string;
  title: string;
  subtitle: string;
  hostName: string;
  mode: RoomMode;
  pendingMode: RoomMode | null;
  transitionAt: string | null;
  status: "LIVE" | "OFFLINE";
  sidebar: "CHAT" | "QA";
  gate: "OPEN" | "WATCH" | "SIGNUP" | "MEMBERS";
  accessPublicationIds: string[];
  signupPublicationIds: string[];
  startsAt: string | null;
  wentLiveAt: string | null;
  recordingUrl: string | null;
  recordingSeconds: number | null;
  /** Old evergreen repeat (Webinar Rooms turns it into a JIT plan); read only, never sent. */
  evergreenEveryMinutes?: number | null;
  /** Before the show (live modes). Missing on Webinar Rooms builds before it. */
  countdownSource?: "NONE" | "MANUAL" | "CALENDAR";
  /** The PubCommand calendar_events id startsAt is copied from (countdownSource CALENDAR). */
  calendarEventRef?: string | null;
  countdownStyle?: "TIMER" | "VIDEO";
  countdownHeadline?: string;
  countdownText?: string;
  countdownAddToCalendar?: boolean;
  countdownVideoUrl?: string | null;
  countdownVideoSeconds?: number | null;
  countdownVideoLoop?: boolean;
  countdownTimerFirst?: boolean;
  autoGoLive?: boolean;
  /** Show the countdown only this many minutes before the start; null = always. */
  countdownLeadMinutes?: number | null;
  /** A full-size picture while the room is off air (until the countdown starts), with an optional link. */
  offlineImageUrl?: string | null;
  offlineImageLink?: string | null;
  /** Cards under the video (Live + chat, Live only, Evergreen); up to 12. */
  resources?: { title: string; body: string; url: string }[];
  /** Evergreen schedule (EVERGREEN rooms). */
  evergreenPlan?: EvergreenPlan | null;
  videoSource?: "IVS" | "EMBED";
  /** YouTube, Vimeo or Wistia link when videoSource = EMBED. */
  embedUrl?: string | null;
  videoWidth?: number;
  gateStyle?: "PAGE" | "OVERLAY";
  /** The entry page and sign-up card (see EntrySettings in modules/rooms/rooms.ts). */
  entry?: EntrySettings | null;
  /** The short link /s/<shortCode> (2–24 letters, numbers or dashes; unique). */
  shortCode?: string | null;
  gateHeadline?: string;
  gateText?: string;
  gateButton?: string;
  questionsEnabled: boolean;
  /** The question box heading; "" = "Ask A Question!". Missing on older Webinar Rooms builds. */
  questionTitle?: string;
  /** A line under the question box heading; "" = none. */
  questionText?: string;
  /** The moderator chat above the room chat (default on). */
  modChat?: boolean;
  offlineMessage: string;
  externalRef: string | null;
  /** Header links: the theme's (BRAND), the room's own topBar (OWN), or none. Webinar Rooms sends capitals. */
  topBarMode?: "BRAND" | "OWN" | "NONE";
  topBar?: Partial<TopBar> | null;
  /** This room's chat rules on top of the brand's (only the parts it overrides). */
  chatRules?: Partial<ChatRules> | null;
  /** Live + chat and Evergreen: a chat per event and what happens to it afterwards. */
  eventChats?: Partial<EventChats> | null;
  updatedAt: string;
  theme?: Partial<RemoteTheme> | null;
  stream?: Partial<RemoteStream> | null;
  ctas?: RemoteCta[];
};

export type RemoteQuestion = { id: string; roomId: string; viewerKey: string; body: string; status: "NEW" | "ANSWERED" | "ARCHIVED"; rank: number; createdAt: string };
/** Room stats from Webinar Rooms: counts only, no names or emails. */
export type RoomReport = {
  watchingNow: number;
  viewers: number;
  paidMembers: number;
  freeViewers: number;
  avgWatchMinutes: number;
  stayed10: number;
  stayed30: number;
  ctaClicks: number;
  clickedViewers: number;
  /** clickedViewers / viewers, 0–1. */
  clickRate: number;
  questions: { total: number; new: number; answered: number };
  chatMessages: number;
  chatters: number;
  ctas: { id: string; name: string; kind: string; clicks: number }[];
  /** Last 48 hours, UTC hour starts. */
  joinsByHour: { hour: string; joins: number }[];
};

/**
 * Room stats for a date and time range (GET …/report?from=&to=&bucket=). Counts only. Every field
 * past RoomReport's is optional: older Webinar Rooms builds leave them out, and pages show "—".
 */
export type RoomStatsReport = Partial<Omit<RoomReport, "ctas">> & {
  range?: { from: string | null; to: string; bucket: "minute" | "five" | "hour" | "day"; statsResetAt: string | null; trackedSince: string | null };
  watchers?: number;
  totalWatchHours?: number;
  stayed60?: number;
  peakViewers?: number;
  peakAt?: string | null;
  ctas?: { id: string; name: string; kind: string; clicks: number; clickers?: number }[];
  sources?: { source: string; viewers: number }[];
  timeline?: { at: string; watchers: number; joins: number; clicks: number }[];
};

export type RoomStatsQuery = { from?: string; to?: string; bucket?: "auto" | "minute" | "five" | "hour" | "day" };

/** staffOnly = locked: only admins, moderators, hosts and the channel's bots (botIds) post. */
export type RemoteChannel = {
  id: string;
  roomId: string;
  name: string;
  staffOnly: boolean;
  botIds?: string[];
  sortOrder: number;
  createdAt: string;
  /** CHANNEL, EVENT or STAFF (the room's moderator chat). Missing on older Webinar Rooms builds. */
  kind?: "CHANNEL" | "EVENT" | "STAFF";
  /** The message pinned at the top of this channel. */
  pinnedMessageId?: string | null;
};
/** A brand's bot: posts into locked channels with its key (shown once, when it is made). */
export type RemoteBot = { id: string; brandRef: string; name: string; avatarUrl: string | null; createdAt: string; revokedAt?: string | null };
/** One event's own chat in a Live + chat or Evergreen room. */
export type RemoteEventChat = {
  id: string;
  name: string;
  eventStartsAt: string | null;
  status: EventChatStatus;
  communityRoomId: string | null;
  removeAt: string | null;
  messageCount: number;
};
/** A chat message as moderators see it: hidden ones included, with their text. */
export type RemoteMessage = { id: string; channelId: string; name: string; body: string; staff: boolean; hidden: boolean; createdAt: string };
export type ScriptLine = { atSecond: number; name: string; body: string };

export class RoomsApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A message people can act on, from an admin API error answer. */
export function errorMessage(status: number, body: unknown): { code: string; message: string } {
  const b = (body && typeof body === "object" ? body : {}) as { error?: unknown; issues?: { path?: string; message?: string }[]; fields?: unknown };
  const code = typeof b.error === "string" ? b.error : `http_${status}`;
  if (status === 401) return { code, message: "Webinar Rooms turned down PubCommand's key. Check ROOMS_API_TOKEN." };
  if (code === "invalid" && Array.isArray(b.issues) && b.issues.length) {
    return { code, message: b.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : String(i.message))).join("; ").slice(0, 400) };
  }
  if (code === "already_exists") return { code, message: "That link name is already used by another room." };
  if (code === "not_found") return { code, message: "That record no longer exists in Webinar Rooms." };
  if (code === "stream_in_use") return { code, message: "A room still uses this stream. Move those rooms to another stream first." };
  if (code === "stream_not_in_brand") return { code, message: "A room can only use its own brand's streams." };
  if (code === "last_channel") return { code, message: "A room needs at least one chat channel. Add another before deleting this one." };
  if (code === "channel_not_found") return { code, message: "That chat channel is not in this room." };
  if (code === "folder_not_found") return { code, message: "That folder is not in this room." };
  if (code === "invalid_from" || code === "invalid_to") return { code, message: "That date and time could not be read. Pick the range again." };
  if (code === "from_after_to") return { code, message: "The start of the range is after its end." };
  if (code === "invalid_bucket") return { code, message: "That timeline step is not one Webinar Rooms knows." };
  if (code === "invalid_host") return { code, message: "That is not a domain name. Type it like live.yourbrand.com." };
  if (code === "default_host") return { code, message: "That is the PubCommand address every brand already uses. Type your own domain." };
  if (code === "reserved_slug") return { code, message: "That address is taken by a page of its own" };
  if (code === "host_taken") return { code, message: "Another brand's rooms already use that domain." };
  if (code === "linked_record_missing") return { code, message: "A linked record (theme or stream) is missing in Webinar Rooms." };
  if (status >= 500) return { code, message: "Webinar Rooms had a problem. Try again in a minute." };
  return { code, message: `Webinar Rooms said: ${code.replace(/_/g, " ")}` };
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Ids from Rooms are cuids; never put anything else into a path. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
function seg(id: string): string {
  if (!ID.test(id)) throw new RoomsApiError(400, "bad_id", "That is not a Webinar Rooms id.");
  return id;
}

export function roomsClient(actor: string, config: RoomsConfig, fetchImpl: FetchLike = fetch) {
  const actorHeader = actor.replace(/[^\w.@:-]/g, "").slice(0, 80) || "pubcommand";

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${config.baseUrl}/live/api/admin${path}`, {
        method,
        headers: {
          authorization: `Bearer ${config.token}`,
          "x-actor": actorHeader,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new RoomsApiError(0, "unreachable", "Webinar Rooms can't be reached right now. Check ROOMS_API_URL or try again.");
    }
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const { code, message } = errorMessage(res.status, data);
      throw new RoomsApiError(res.status, code, message);
    }
    return data as T;
  }

  const q = (brandRef: string) => `?brandRef=${encodeURIComponent(brandRef)}`;

  return {
    config,
    // Lists are filtered by Webinar Rooms and again here, so another brand's records never leak in.
    listRooms: async (brandRef: string) => (await call<{ rooms: RemoteRoom[] }>("GET", `/rooms${q(brandRef)}`)).rooms.filter((r) => r.brandRef === brandRef),
    /** Link names are unique across every brand: is this one used by any room? */
    slugTaken: async (slug: string) => (await call<{ rooms: Pick<RemoteRoom, "slug">[] }>("GET", "/rooms")).rooms.some((r) => r.slug === slug),
    /** Rooms whose countdown follows this Calendar event (any brand: callers check brandRef). */
    roomsForEvent: async (calendarEventRef: string) =>
      (await call<{ rooms: RemoteRoom[] }>("GET", `/rooms?calendarEventRef=${encodeURIComponent(calendarEventRef)}`)).rooms.filter((r) => r.calendarEventRef === calendarEventRef),
    /** Every room (all brands), for the nightly Calendar resync. */
    allRooms: async () => (await call<{ rooms: RemoteRoom[] }>("GET", "/rooms")).rooms,
    /** The next evergreen sessions, ISO times. */
    /** Sign-ups, newest first. Contact details: staff screens only, never audit metadata. */
    registrations: async (roomId: string, opts: { limit?: number; cursor?: string | null } = {}) => {
      const q = new URLSearchParams({ limit: String(Math.max(1, Math.min(200, Math.trunc(opts.limit ?? 50)))) });
      if (opts.cursor) q.set("cursor", opts.cursor);
      return call<{ registrations: RemoteRegistration[]; nextCursor: string | null }>("GET", `/rooms/${seg(roomId)}/registrations?${q.toString()}`);
    },
    /** Sign someone up from a landing page elsewhere (SIGNUP or WATCH rooms); returns their personal join link. */
    register: async (roomId: string, body: RegistrationInput) => call<{ joinLink: string; sessionStartsAt: string | null }>("POST", `/rooms/${seg(roomId)}/registrations`, body),
    sessions: async (roomId: string, count = 5) => (await call<{ sessions: string[] }>("GET", `/rooms/${seg(roomId)}/sessions?count=${Math.max(1, Math.min(10, Math.trunc(count)))}`)).sessions,
    getRoom: async (id: string) => (await call<{ room: RemoteRoom }>("GET", `/rooms/${seg(id)}`)).room,
    /** A copy of the room (settings, CTAs and folders, pre-loaded chat, channels), off air. 409 when the slug is taken. */
    duplicateRoom: async (id: string, body: { title?: string; slug?: string }) => (await call<{ room: RemoteRoom }>("POST", `/rooms/${seg(id)}/duplicate`, body)).room,
    createRoom: async (body: Record<string, unknown>) => (await call<{ room: RemoteRoom }>("POST", "/rooms", body)).room,
    updateRoom: async (id: string, body: Record<string, unknown>) => (await call<{ room: RemoteRoom }>("PATCH", `/rooms/${seg(id)}`, body)).room,
    setStatus: async (id: string, status: "LIVE" | "OFFLINE") => (await call<{ room: RemoteRoom }>("POST", `/rooms/${seg(id)}/status`, { status })).room,
    setMode: async (id: string, mode: RoomMode) => (await call<{ room: RemoteRoom }>("POST", `/rooms/${seg(id)}/mode`, { mode })).room,
    report: async (id: string) => call<RoomReport>("GET", `/rooms/${seg(id)}/report`),
    /** Stats for a range (ISO from/to, timeline bucket). 400 invalid_from / invalid_to / from_after_to / invalid_bucket. */
    stats: async (id: string, query: RoomStatsQuery = {}) => {
      const q = new URLSearchParams();
      if (query.from) q.set("from", query.from);
      if (query.to) q.set("to", query.to);
      if (query.bucket) q.set("bucket", query.bucket);
      const qs = q.toString();
      return call<RoomStatsReport>("GET", `/rooms/${seg(id)}/report${qs ? `?${qs}` : ""}`);
    },
    /** Platform admins only (PubCommand checks): count stats from now on. Nothing is deleted. */
    resetStats: async (id: string) => call<{ statsResetAt: string | null }>("POST", `/rooms/${seg(id)}/stats-reset`),
    /** Undo a stats reset: count everything again. */
    undoStatsReset: async (id: string) => call<{ statsResetAt: null }>("DELETE", `/rooms/${seg(id)}/stats-reset`),

    listChannels: async (roomId: string) => (await call<{ channels: RemoteChannel[] }>("GET", `/rooms/${seg(roomId)}/channels`)).channels,
    createChannel: async (roomId: string, body: { name: string; staffOnly: boolean; sortOrder?: number; botIds?: string[] }) =>
      (await call<{ channel: RemoteChannel }>("POST", `/rooms/${seg(roomId)}/channels`, body)).channel,
    updateChannel: async (id: string, body: { name?: string; staffOnly?: boolean; sortOrder?: number; botIds?: string[]; eventAction?: EventChatAction }) =>
      (await call<{ channel: RemoteChannel }>("PATCH", `/channels/${seg(id)}`, body)).channel,
    deleteChannel: async (id: string) => call<{ ok: true }>("DELETE", `/channels/${seg(id)}`),
    /** A room's event chats, newest first (404 on Webinar Rooms builds before event chats). */
    listEventChats: async (roomId: string) => {
      const data = await call<RemoteEventChat[] | { eventChats?: RemoteEventChat[]; channels?: RemoteEventChat[] }>("GET", `/rooms/${seg(roomId)}/event-chats`);
      return Array.isArray(data) ? data : (data?.eventChats ?? data?.channels ?? []);
    },

    /** The brand's bots (404 on Webinar Rooms builds before bots). */
    listBots: async (brandRef: string) => (await call<{ bots: RemoteBot[] }>("GET", `/bots${q(brandRef)}`)).bots.filter((b) => b.brandRef === brandRef),
    /** Makes a bot; its key comes back only here. Never log, audit or put the key in a link. */
    createBot: async (body: { brandRef: string; name: string; avatarUrl?: string }) => call<{ bot: RemoteBot; key: string }>("POST", "/bots", body),
    deleteBot: async (id: string) => call<{ ok: true }>("DELETE", `/bots/${seg(id)}`),
    /** The room's latest 200 messages, newest first, hidden ones included. */
    listMessages: async (roomId: string) => (await call<{ messages: RemoteMessage[] }>("GET", `/rooms/${seg(roomId)}/messages`)).messages,
    postMessage: async (roomId: string, body: { channelId: string; body: string; name: string }) =>
      (await call<{ message: RemoteMessage }>("POST", `/rooms/${seg(roomId)}/messages`, body)).message,
    setMessageHidden: async (id: string, hidden: boolean) => call<{ ok: true }>("PATCH", `/messages/${seg(id)}`, { hidden }),
    getScript: async (roomId: string) => (await call<{ messages: ScriptLine[] }>("GET", `/rooms/${seg(roomId)}/script`)).messages,
    /** Replaces the whole evergreen chat script. */
    putScript: async (roomId: string, messages: ScriptLine[]) => call<{ count: number }>("PUT", `/rooms/${seg(roomId)}/script`, { messages }),

    listStreams: async (brandRef: string) => (await call<{ streams: RemoteStream[] }>("GET", `/streams${q(brandRef)}`)).streams.filter((st) => st.brandRef === brandRef),
    getStream: async (id: string) => (await call<{ stream: RemoteStream }>("GET", `/streams/${seg(id)}`)).stream,
    createStream: async (body: Record<string, unknown>) => (await call<{ stream: RemoteStream }>("POST", "/streams", body)).stream,
    updateStream: async (id: string, body: Record<string, unknown>) => (await call<{ stream: RemoteStream }>("PATCH", `/streams/${seg(id)}`, body)).stream,
    deleteStream: async (id: string) => call<{ ok: true }>("DELETE", `/streams/${seg(id)}`),

    /** Every theme (all brands): callers keep only ownerRef = their brand. */
    /** ownerRef: only that brand's themes (newer Webinar Rooms; older builds ignore it and list all, so callers still filter). */
    listThemes: async (ownerRef?: string) => (await call<{ themes: RemoteTheme[] }>("GET", ownerRef ? `/themes?ownerRef=${encodeURIComponent(ownerRef)}` : "/themes")).themes,
    getTheme: async (id: string) => (await call<{ theme: RemoteTheme }>("GET", `/themes/${seg(id)}`)).theme,
    createTheme: async (body: Record<string, unknown>) => (await call<{ theme: RemoteTheme }>("POST", "/themes", body)).theme,
    updateTheme: async (id: string, body: Record<string, unknown>) => (await call<{ theme: RemoteTheme }>("PATCH", `/themes/${seg(id)}`, body)).theme,
    /** Delete a theme no room uses. Webinar Rooms builds without theme delete answer 404/405. */
    deleteTheme: async (id: string) => {
      await call<unknown>("DELETE", `/themes/${seg(id)}`);
    },

    createCta: async (roomId: string, body: Record<string, unknown>) => (await call<{ cta: RemoteCta }>("POST", `/rooms/${seg(roomId)}/ctas`, body)).cta,
    updateCta: async (id: string, body: Record<string, unknown>) => (await call<{ cta: RemoteCta }>("PATCH", `/ctas/${seg(id)}`, body)).cta,
    deleteCta: async (id: string) => call<{ ok: true }>("DELETE", `/ctas/${seg(id)}`),
    showCta: async (id: string, show: boolean) => (await call<{ cta: RemoteCta }>("POST", `/ctas/${seg(id)}/show`, { show })).cta,
    /** The room's CTAs and CTA folders (folders is [] on Webinar Rooms builds before folders). */
    listCtas: async (roomId: string) => {
      const data = await call<{ ctas: RemoteCta[]; folders?: RemoteCtaFolder[] }>("GET", `/rooms/${seg(roomId)}/ctas`);
      return { ctas: data.ctas ?? [], folders: data.folders ?? [] };
    },
    /** Fire or hide several CTAs in one update: the listed ones, or every CTA in a folder. */
    showCtas: async (roomId: string, body: { show: boolean; ctaIds: string[] } | { show: boolean; folderId: string } | { show: false; all: true }) => {
      if ("ctaIds" in body) body.ctaIds.forEach(seg);
      else if ("folderId" in body) seg(body.folderId);
      return (await call<{ ctas: RemoteCta[] }>("POST", `/rooms/${seg(roomId)}/ctas/show`, body)).ctas;
    },
    createCtaFolder: async (roomId: string, body: { name: string; sortOrder?: number }) =>
      (await call<{ folder: RemoteCtaFolder }>("POST", `/rooms/${seg(roomId)}/cta-folders`, body)).folder,
    updateCtaFolder: async (id: string, body: { name?: string; sortOrder?: number }) =>
      (await call<{ folder: RemoteCtaFolder }>("PATCH", `/cta-folders/${seg(id)}`, body)).folder,
    /** Its CTAs move to "No folder"; none are deleted. */
    deleteCtaFolder: async (id: string) => call<{ ok: true }>("DELETE", `/cta-folders/${seg(id)}`),

    listQuestions: async (roomId: string, status?: RemoteQuestion["status"]) =>
      (await call<{ questions: RemoteQuestion[] }>("GET", `/rooms/${seg(roomId)}/questions${status ? `?status=${status}` : ""}`)).questions,
    updateQuestion: async (id: string, body: { status?: RemoteQuestion["status"]; rank?: number }) =>
      (await call<{ question: RemoteQuestion }>("PATCH", `/questions/${seg(id)}`, body)).question,

    /** The brand's user badges, in order (404 on Webinar Rooms builds before badges). */
    listBadges: async (brandRef: string) => (await call<{ badges: RemoteBadge[] }>("GET", `/badges${q(brandRef)}`)).badges.filter((b) => b.brandRef === brandRef),
    createBadge: async (body: BadgeBody & { brandRef: string; name: string }) => (await call<{ badge: RemoteBadge }>("POST", "/badges", body)).badge,
    updateBadge: async (id: string, body: BadgeBody) => (await call<{ badge: RemoteBadge }>("PATCH", `/badges/${seg(id)}`, body)).badge,
    /** Old messages keep the id; they simply stop showing the badge. */
    deleteBadge: async (id: string) => call<{ ok: true }>("DELETE", `/badges/${seg(id)}`),
    /** The chat as moderators see it: the latest 200 messages, newest first, hidden and held ones included; one channel when channelId is given. */
    /** Each brand's room address (every brand when brandRef is left out) and the default address brands without one use. 404 on Webinar Rooms builds before brand hosts. */
    brandHosts: async (brandRef?: string) =>
      call<{ defaultOrigin: string | null; hosts: RemoteBrandHost[] }>("GET", `/brand-hosts${brandRef ? q(brandRef) : ""}`),
    /** Sets the brand's own room domain (it must already serve Webinar Rooms over HTTPS), or null to go back to the default address. */
    setBrandHost: async (brandRef: string, host: string | null) =>
      call<{ brandRef: string; host: string | null; origin: string | null }>("PUT", `/brand-hosts/${seg(brandRef)}`, { host }),
    listChatLog: async (roomId: string, channelId?: string) =>
      (await call<{ messages: RemoteChatMessage[] }>("GET", `/rooms/${seg(roomId)}/messages${channelId ? `?channel=${seg(channelId)}` : ""}`)).messages,
  };
}

/** A brand's user badge, shown next to names in chat. Rules: PRODUCT (owns one of publicationIds), PAID (any paid member), MANUAL (memberIds). */
export type RemoteBadge = {
  id: string;
  brandRef: string;
  name: string;
  color: string;
  icon: string;
  rule: "PRODUCT" | "PAID" | "MANUAL";
  /** calendar_publications ids (the ids a website member's access holds). */
  publicationIds: string[];
  /** Website member ids (web_members). */
  memberIds: string[];
  showInChat: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};
export type BadgeBody = Partial<Pick<RemoteBadge, "name" | "color" | "icon" | "rule" | "publicationIds" | "memberIds" | "showInChat" | "sortOrder">>;

/** A chat message as the room chat draws it, plus what moderators also see (held, hidden, reports). Older builds send only the RemoteMessage parts. */
export type RemoteChatMessage = RemoteMessage & {
  role?: "MODERATOR" | "HOST" | "ADMIN" | "EXPERT" | "BOT" | null;
  /** Staff: their chat label from PubCommand (e.g. "Publisher"). */
  roleLabel?: string | null;
  /** Badge ids earned when posted; names, colors and icons come from the brand's badges. */
  badgeIds?: string[];
  avatarUrl?: string | null;
  avatarColor?: string | null;
  replyTo?: { id: string; name: string; body: string } | null;
  held?: boolean;
  heldReason?: string | null;
  reportCount?: number;
};

/** A brand's own room domain in Webinar Rooms (brandRef = the PubCommand brand id). */
export type RemoteBrandHost = { brandRef: string; host: string; origin: string; updatedAt: string };

export type RoomsClient = ReturnType<typeof roomsClient>;
