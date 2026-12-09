import { appendOrgAudit } from "@pubcommand/db";
import { RoomsBotError, roomsBotClient } from "../rooms/bot-client";
import { brandsWithBotKeys, loadBotKey } from "../rooms/bot-key";
import { roomsConfig } from "../rooms/client";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { ToolError, date, str, type Tool } from "./tool-kit";

/**
 * Live Rooms bots for AI agents: an organization agent acts as the brand's room bot, with the bot key
 * an admin stored on Live Rooms → Bots → "Use with AI agents" (features/rooms/bot-key.ts). The tools
 * call Webinar Rooms' bot API (`<rooms site>/live/api/bot/*`) with that key as the Bearer token; Webinar
 * Rooms limits the bot to its own brand's channels it is ticked on. The key never appears in a result,
 * an error or a log. Reading needs rooms.read in the brand; posting needs rooms.live (like a host's post).
 */

const ROOMS = "rooms";

/** Test seam: the fetch the bot client uses. */
type Deps = { fetch?: (input: string, init: RequestInit) => Promise<Response>; env?: Record<string, string | undefined> };

function entitled(ctx: AgentContext) {
  return ctx.subject.entitledModuleIds.includes(ROOMS);
}

/** Organization agents of an organization with Live Rooms, who can read it in at least one brand. */
function readable(ctx: AgentContext) {
  return ctx.scope === "organization" && entitled(ctx) && ctx.brands.some((brand) => agentCan(ctx, "rooms.read", brand.id));
}

const brandArg = {
  brand: { type: "string", description: "Brand id, slug or name (see list_brands). Leave out to use your default brand, or the only brand with a stored bot key." },
};

/** The brand to act in: the one named, else the default brand when it has a key, else the only brand with a key. */
export async function botBrand(ctx: AgentContext, args: Record<string, unknown>, permission: "rooms.read" | "rooms.live") {
  if (ctx.scope !== "organization") throw new ToolError("Room bots are for organization agents.");
  if (!entitled(ctx)) throw new ToolError("Live Rooms is turned off for this organization.");
  const wanted = str(args, "brand", 100);
  let brand: AgentContext["brands"][number] | null;
  if (wanted) {
    brand = pickBrand(ctx, wanted);
    if (!brand) throw new ToolError("No brand by that name you can work in. Call list_brands.");
  } else {
    const usable = ctx.brands.filter((b) => agentCan(ctx, "rooms.read", b.id));
    const keyed = await brandsWithBotKeys(ctx.organization.id, usable.map((b) => b.id));
    const fallback = pickBrand(ctx, undefined);
    const withKeys = usable.filter((b) => keyed.has(b.id));
    if (fallback && keyed.has(fallback.id)) brand = fallback;
    else if (withKeys.length === 1) brand = withKeys[0]!;
    else if (withKeys.length > 1) throw new ToolError(`Several brands have a room bot: ${withKeys.map((b) => b.name).join(", ")}. Say which with brand.`);
    else throw new ToolError("No brand has a room bot for AI agents yet. An organization admin stores one on Live Rooms → Bots → Use with AI agents.");
  }
  if (!agentCan(ctx, "rooms.read", brand.id) || !agentCan(ctx, permission, brand.id)) throw new ToolError(`You do not have permission for that (${permission}). Ask an admin to change your access in AI Agents MCP.`);
  return brand;
}

async function botFor(ctx: AgentContext, brand: { id: string; name: string }, deps: Deps) {
  const config = roomsConfig(deps.env);
  if (!config) throw new ToolError("Live Rooms is not connected to Webinar Rooms yet.");
  let stored: Awaited<ReturnType<typeof loadBotKey>>;
  try {
    stored = await loadBotKey(ctx.organization.id, brand.id);
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : "The stored bot key cannot be read.");
  }
  if (!stored) throw new ToolError(`${brand.name} has no room bot for AI agents. An organization admin stores one on Live Rooms → Bots → Use with AI agents.`);
  return { botId: stored.botId, client: roomsBotClient(config.baseUrl, stored.key, deps.fetch) };
}

/** Webinar Rooms errors become tool errors (their messages never carry the key). */
async function guarded<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof RoomsBotError) throw new ToolError(error.message);
    throw error;
  }
}

export function roomBotTools(deps: Deps = {}): Tool[] {
  return [
    {
      name: "list_room_bot_channels",
      title: "List the room bot's chat channels",
      description:
        "Live Rooms: the brand's room bot (stored by an admin on Live Rooms → Bots → Use with AI agents) and the chat channels it may read and post in, with each channel's room (id, slug, title, status) and whether it is locked or closed. Use the channel ids with read_room_chat and post_room_message.",
      inputSchema: { type: "object", properties: { ...brandArg }, additionalProperties: false },
      effect: "read",
      available: readable,
      run: async (ctx, args) => {
        const brand = await botBrand(ctx, args, "rooms.read");
        const { client } = await botFor(ctx, brand, deps);
        const result = await guarded(() => client.channels());
        return {
          data: {
            brand: brand.name,
            bot: result.bot,
            channels: result.channels,
            ...(result.channels.length ? {} : { message: "The bot is not ticked on any channel yet. An admin ticks it on a channel in the room's Chat tab." }),
          },
          targetType: "room_bot",
          targetId: result.bot.id,
        };
      },
    },
    {
      name: "read_room_chat",
      title: "Read a room chat channel",
      description:
        "Live Rooms: up to 100 recent visible messages (oldest first) in a chat channel the brand's room bot may read. Pass since (an ISO time, e.g. the last message's createdAt) to get only newer messages. Channel ids come from list_room_bot_channels.",
      inputSchema: {
        type: "object",
        properties: {
          channelId: { type: "string", description: "The channel id from list_room_bot_channels." },
          since: { type: "string", description: "Optional ISO 8601 time: only messages after it." },
          ...brandArg,
        },
        required: ["channelId"],
        additionalProperties: false,
      },
      effect: "read",
      available: readable,
      run: async (ctx, args) => {
        const channelId = str(args, "channelId", 80)?.trim();
        if (!channelId) throw new ToolError("channelId is required. Call list_room_bot_channels.");
        const since = date(args, "since")?.toISOString();
        const brand = await botBrand(ctx, args, "rooms.read");
        const { client } = await botFor(ctx, brand, deps);
        const messages = await guarded(() => client.messages(channelId, since));
        return { data: { brand: brand.name, channelId, messages, latest: messages.at(-1)?.createdAt ?? since ?? null }, targetType: "room_channel", targetId: channelId };
      },
    },
    {
      name: "post_room_message",
      title: "Post in a room chat as the bot",
      description:
        "Live Rooms: post a message (up to 2,000 characters) in a chat channel as the brand's room bot, under the bot's name. Viewers see it live. The bot must be ticked on the channel (see list_room_bot_channels). The chat's link and word rules still apply. Audited.",
      inputSchema: {
        type: "object",
        properties: {
          channelId: { type: "string", description: "The channel id from list_room_bot_channels." },
          body: { type: "string", maxLength: 2000, description: "The message text." },
          ...brandArg,
        },
        required: ["channelId", "body"],
        additionalProperties: false,
      },
      effect: "write",
      permission: "rooms.live",
      available: (ctx) => readable(ctx) && ctx.brands.some((brand) => agentCan(ctx, "rooms.live", brand.id)),
      run: async (ctx, args) => {
        const channelId = str(args, "channelId", 80)?.trim();
        if (!channelId) throw new ToolError("channelId is required. Call list_room_bot_channels.");
        const raw = args.body;
        if (typeof raw !== "string" || !raw.trim()) throw new ToolError("body is required: the message text.");
        if (raw.length > 2000) throw new ToolError("body is too long: 2,000 characters at most.");
        const brand = await botBrand(ctx, args, "rooms.live");
        const { botId, client } = await botFor(ctx, brand, deps);
        const message = await guarded(() => client.post(channelId, raw.trim()));
        await appendOrgAudit(ctx.organization.id, {
          actorId: ctx.agent.userId,
          action: "rooms.bot.agent_posted",
          targetType: "room_message",
          targetId: message.id,
          metadata: { brandId: brand.id, app: ROOMS, channelId, botId, agentId: ctx.agent.id },
        });
        return { data: { brand: brand.name, channelId, message, posted: true }, targetType: "room_message", targetId: message.id };
      },
    },
  ];
}

export const ROOM_BOT_TOOLS: Tool[] = roomBotTools();
