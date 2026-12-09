import { Button } from "@pubcommand/ui";
import { removeAgentBotKeyAction, saveAgentBotKeyAction } from "./bot-key-actions";
import type { BotKeyStatus } from "./bot-key";
import type { RemoteBot } from "./client";

/**
 * Live Rooms → Bots → "Use with AI agents": which bot this brand's AI agents (PubCommand MCP) post
 * as. Shows only "Key saved (wrb_…1234)"; the stored key is never sent to the browser.
 */
export function BotAgentsSection({ brandName, status, bots }: { brandName: string; status: BotKeyStatus | null; bots: RemoteBot[] }) {
  const bot = status ? bots.find((b) => b.id === status.botId) : null;
  return (
    <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 text-sm sm:p-5">
      <h2 className="text-base font-semibold">Use with AI agents</h2>
      <p className="text-muted">
        Store one bot&apos;s key here and {brandName}&apos;s AI agents (Claude, ChatGPT or Cursor connected to the PubCommand MCP) can list the bot&apos;s channels, read their chat and post as the bot.
        The bot still posts only where it is ticked (room → Chat → the channel).
      </p>
      {status ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-canvas p-3">
          <span>
            Key saved (<span className="font-mono">{status.hint}</span>) for <strong>{bot ? bot.name : "a bot no longer in this brand"}</strong>.
          </span>
          <form action={removeAgentBotKeyAction} className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" required className="h-4 w-4" />
              AI agents stop posting
            </label>
            <Button type="submit" size="sm" variant="danger">
              Remove key
            </Button>
          </form>
        </div>
      ) : (
        <p className="text-muted">No key stored yet: AI agents cannot post as a bot.</p>
      )}
      <form action={saveAgentBotKeyAction} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="font-medium">{status ? "Replace with another bot's key" : "Paste a bot's key"}</span>
          <input name="key" type="password" required autoComplete="off" spellCheck={false} placeholder="wrb_…" className="pc-control min-w-0 font-mono text-xs" />
        </label>
        <Button type="submit" size="sm">
          Save key
        </Button>
      </form>
      <p className="text-xs text-muted">The key is stored encrypted and never shown again. Or tick &quot;Use with AI agents&quot; when you add a bot below.</p>
    </section>
  );
}
