import { Button } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { createBotAction, deleteBotAction } from "@/features/rooms/actions";
import { BotAgentsSection } from "@/features/rooms/bot-agents";
import { BotCreator } from "@/features/rooms/bot-form";
import { botKeyStatus } from "@/features/rooms/bot-key";
import type { RemoteBot } from "@/features/rooms/client";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, unlessOlder } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { roomsAt } from "../../../../../../../../../modules/rooms/rooms";

/**
 * The brand's bots: named posters for locked chat channels (new issues, market closes, alerts).
 * Organization admins (rooms.manage) only, like Streams: a bot's key can post as the brand.
 */
export default async function BotsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let bots: RemoteBot[] | null;
  try {
    bots = await unlessOlder(api.listBots(ctx.brand.id));
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  if (!bots) return <ApiProblem message="Webinar Rooms needs its latest update before bots can be added here." />;
  const agentKey = await botKeyStatus(ctx.resolved.id, ctx.brand.id);
  const image = (url: string) => (url.startsWith("/") ? roomsAt(roomsOrigin, url) : url);
  const endpoint = roomsAt(roomsOrigin, "/api/bot/messages");
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        A bot posts into locked chat channels under its own name, for example new issues, market closes or trade alerts sent by another system. Tick a bot on a channel in a room&apos;s Chat tab to let
        it post there.
      </p>

      <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">{ctx.brand.name}&apos;s bots</h2>
        {bots.length === 0 ? <p className="text-sm text-muted">No bots yet. Add one below.</p> : null}
        <ul className="divide-y divide-line">
          {bots.map((bot) => (
            <li key={bot.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex min-w-0 items-center gap-3">
                {bot.avatarUrl ? (
                  <img src={image(bot.avatarUrl)} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-canvas text-sm font-semibold">{bot.name.slice(0, 1).toUpperCase()}</span>
                )}
                <span className="min-w-0">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{bot.name}</span>
                  <span className="block text-xs text-muted">Added {new Date(bot.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                </span>
              </span>
              <form action={deleteBotAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="botId" value={bot.id} />
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" required className="h-4 w-4" />
                  Its key stops working
                </label>
                <Button type="submit" size="sm" variant="danger">
                  Delete bot
                </Button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Add a bot</h2>
        <BotCreator action={createBotAction} />
      </section>

      <BotAgentsSection brandName={ctx.brand.name} status={agentKey} bots={bots} />

      <section className="max-w-3xl space-y-2 rounded-xl border border-line bg-white p-4 text-sm sm:p-5">
        <h2 className="text-base font-semibold">How a bot posts</h2>
        <p className="text-muted">The system that posts (Zapier, a script, an alert service) sends each message to Webinar Rooms with the bot&apos;s key:</p>
        <pre className="overflow-x-auto rounded-md bg-canvas p-3 font-mono text-xs">{`POST ${endpoint}
Authorization: Bearer <the bot's key>
Content-Type: application/json

{ "channelId": "<the channel's id>", "body": "The market closed up 1.2%." }`}</pre>
        <p className="text-xs text-muted">
          The channel must be locked and have the bot ticked (room → Chat → the channel). Channel ids are shown under each channel on the Chat tab. Keep keys out of email and chat: anyone with a key
          can post as the bot. Lost a key? Delete the bot and add it again.
        </p>
      </section>
    </div>
  );
}
