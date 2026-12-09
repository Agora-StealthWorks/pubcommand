/**
 * Webinar Rooms' bot API (`/live/api/bot/*` on the rooms site), called with one bot's key as
 * `Authorization: Bearer wrb_…`. Used by the MCP room-bot tools (features/agents/rooms-bot-tools.ts)
 * and to check a pasted key on Live Rooms → Bots. The key goes only into that header: never into a
 * URL, an error message or a log. Webinar Rooms limits a bot to its own brand's channels it is ticked on.
 */

export type BotChannel = {
  id: string;
  name: string;
  /** Only admins, moderators and bots may post (a locked channel). */
  locked: boolean;
  closed: boolean;
  room: { id: string; slug: string; title: string; status: string };
};
export type BotMessage = { id: string; name: string; body: string; role: string; replyToId: string | null; createdAt: string };

export class RoomsBotError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A message an agent or admin can act on. Never repeats anything that was sent (the key included). */
export function botErrorMessage(status: number, body: unknown): { code: string; message: string } {
  const b = (body && typeof body === "object" ? body : {}) as { error?: unknown; issues?: { path?: string; message?: string }[] };
  // Only Webinar Rooms' own short codes (not_allowed, invalid…) are repeated, never other text.
  const code = typeof b.error === "string" && /^[a-z][a-z_]{0,39}$/.test(b.error) && !b.error.includes("wrb") ? b.error : `http_${status}`;
  if (status === 401) return { code: "unauthorized", message: "Webinar Rooms turned down the stored bot key (the bot may have been deleted). An admin saves a new key on Live Rooms → Bots." };
  if (status === 403) return { code, message: "This bot is not allowed in that channel. An admin ticks the bot on the channel (room → Chat), or call list_room_bot_channels." };
  if (status === 429) return { code, message: "Webinar Rooms is limiting this bot's posts. Wait a little and try again." };
  if (code === "invalid" && Array.isArray(b.issues) && b.issues.length) {
    return { code, message: `Webinar Rooms refused it: ${b.issues.map((i) => (i.path ? `${String(i.path).slice(0, 40)}: ${String(i.message).slice(0, 120)}` : String(i.message).slice(0, 120))).join("; ")}`.slice(0, 400) };
  }
  if (status >= 500) return { code, message: "Webinar Rooms had a problem. Try again in a minute." };
  return { code, message: `Webinar Rooms said: ${code.replace(/_/g, " ")}` };
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Channel ids are cuids: nothing else goes into a query string. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** baseUrl: ROOMS_API_URL (server to server; the bot API answers on every Rooms address). */
export function roomsBotClient(baseUrl: string, key: string, fetchImpl: FetchLike = fetch) {
  const base = baseUrl.replace(/\/+$/, "");

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}/live/api/bot${path}`, {
        method,
        headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new RoomsBotError(0, "unreachable", "Webinar Rooms can't be reached right now. Try again in a minute.");
    }
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const { code, message } = botErrorMessage(res.status, data);
      throw new RoomsBotError(res.status, code, message);
    }
    return data as T;
  }

  function channelId(id: string): string {
    if (!ID.test(id)) throw new RoomsBotError(400, "bad_id", "That is not a channel id. Call list_room_bot_channels.");
    return id;
  }

  return {
    /** The bot and the channels it may read and post in (its own brand's, ticked on, not the moderator chat). */
    channels: async () => call<{ bot: { id: string; name: string }; channels: BotChannel[] }>("GET", "/channels"),
    /** Up to 100 visible messages, oldest first; `since` (ISO time) returns only newer ones. */
    messages: async (id: string, since?: string) => {
      const params = new URLSearchParams({ channel: channelId(id) });
      if (since) params.set("since", since);
      return (await call<{ messages: BotMessage[] }>("GET", `/messages?${params.toString()}`)).messages;
    },
    post: async (id: string, body: string) => (await call<{ message: { id: string; createdAt: string } }>("POST", "/messages", { channelId: channelId(id), body })).message,
  };
}
