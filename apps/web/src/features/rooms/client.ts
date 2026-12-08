/**
 * Client for the Webinar Rooms admin API (`/api/admin/*` on the standalone Rooms app).
 * Configured by ROOMS_API_URL and ROOMS_API_TOKEN (DEPLOY.md); ROOMS_PUBLIC_URL is the viewer
 * address (defaults to ROOMS_API_URL). Every call sends `x-actor` so the Rooms audit trail names
 * the PubCommand user. Rooms stores no names of brands or publications: only their ids.
 */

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
  fontDisplay: string;
  fontEditorial: string;
  fontBody: string;
  disclosure: string;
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
  kind: "BANNER" | "PINNED" | "POPUP" | "HIGHLIGHT";
  name: string;
  headline: string;
  body: string;
  buttonText: string;
  buttonUrl: string;
  countdownEndsAt: string | null;
  trigger: "MANUAL" | "AT_MINUTE" | "AT_TIME" | "WATCHED_MINUTES";
  triggerMinute: number | null;
  triggerAt: string | null;
  showing: boolean;
  hidden: boolean;
  sortOrder: number;
};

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
  gate: "OPEN" | "SIGNUP" | "MEMBERS";
  accessPublicationIds: string[];
  signupPublicationIds: string[];
  startsAt: string | null;
  wentLiveAt: string | null;
  recordingUrl: string | null;
  recordingSeconds: number | null;
  questionsEnabled: boolean;
  offlineMessage: string;
  externalRef: string | null;
  updatedAt: string;
  theme?: Partial<RemoteTheme> | null;
  stream?: Partial<RemoteStream> | null;
  ctas?: RemoteCta[];
};

export type RemoteQuestion = { id: string; roomId: string; viewerKey: string; body: string; status: "NEW" | "ANSWERED" | "ARCHIVED"; rank: number; createdAt: string };
export type RoomReport = { viewers: number; members: number; signups: number; avgWatchedSeconds: number; ctaClicks: number; questions: number };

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
      res = await fetchImpl(`${config.baseUrl}/api/admin${path}`, {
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
    getRoom: async (id: string) => (await call<{ room: RemoteRoom }>("GET", `/rooms/${seg(id)}`)).room,
    createRoom: async (body: Record<string, unknown>) => (await call<{ room: RemoteRoom }>("POST", "/rooms", body)).room,
    updateRoom: async (id: string, body: Record<string, unknown>) => (await call<{ room: RemoteRoom }>("PATCH", `/rooms/${seg(id)}`, body)).room,
    setStatus: async (id: string, status: "LIVE" | "OFFLINE") => (await call<{ room: RemoteRoom }>("POST", `/rooms/${seg(id)}/status`, { status })).room,
    setMode: async (id: string, mode: RoomMode) => (await call<{ room: RemoteRoom }>("POST", `/rooms/${seg(id)}/mode`, { mode })).room,
    report: async (id: string) => call<RoomReport>("GET", `/rooms/${seg(id)}/report`),

    listStreams: async (brandRef: string) => (await call<{ streams: RemoteStream[] }>("GET", `/streams${q(brandRef)}`)).streams.filter((st) => st.brandRef === brandRef),
    getStream: async (id: string) => (await call<{ stream: RemoteStream }>("GET", `/streams/${seg(id)}`)).stream,
    createStream: async (body: Record<string, unknown>) => (await call<{ stream: RemoteStream }>("POST", "/streams", body)).stream,
    updateStream: async (id: string, body: Record<string, unknown>) => (await call<{ stream: RemoteStream }>("PATCH", `/streams/${seg(id)}`, body)).stream,
    deleteStream: async (id: string) => call<{ ok: true }>("DELETE", `/streams/${seg(id)}`),

    getTheme: async (id: string) => (await call<{ theme: RemoteTheme }>("GET", `/themes/${seg(id)}`)).theme,
    createTheme: async (body: Record<string, unknown>) => (await call<{ theme: RemoteTheme }>("POST", "/themes", body)).theme,
    updateTheme: async (id: string, body: Record<string, unknown>) => (await call<{ theme: RemoteTheme }>("PATCH", `/themes/${seg(id)}`, body)).theme,

    createCta: async (roomId: string, body: Record<string, unknown>) => (await call<{ cta: RemoteCta }>("POST", `/rooms/${seg(roomId)}/ctas`, body)).cta,
    updateCta: async (id: string, body: Record<string, unknown>) => (await call<{ cta: RemoteCta }>("PATCH", `/ctas/${seg(id)}`, body)).cta,
    deleteCta: async (id: string) => call<{ ok: true }>("DELETE", `/ctas/${seg(id)}`),
    showCta: async (id: string, show: boolean) => (await call<{ cta: RemoteCta }>("POST", `/ctas/${seg(id)}/show`, { show })).cta,

    listQuestions: async (roomId: string, status?: RemoteQuestion["status"]) =>
      (await call<{ questions: RemoteQuestion[] }>("GET", `/rooms/${seg(roomId)}/questions${status ? `?status=${status}` : ""}`)).questions,
    updateQuestion: async (id: string, body: { status?: RemoteQuestion["status"]; rank?: number }) =>
      (await call<{ question: RemoteQuestion }>("PATCH", `/questions/${seg(id)}`, body)).question,
  };
}

export type RoomsClient = ReturnType<typeof roomsClient>;
