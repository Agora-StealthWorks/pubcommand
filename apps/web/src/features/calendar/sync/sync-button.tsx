import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { PROVIDER_LABEL, providerEnv, SYNC_PROVIDERS } from "../../../../../../modules/editorial/sync-providers";
import { startConnectAction } from "./actions";
import { ProviderMark } from "./provider-mark";

/** The Calendar's "Sync" button: a small panel to connect Outlook / Google or get a subscribe link. */
export function SyncButton() {
  return (
    <details className="relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <span aria-hidden>⟳</span> Sync
      </summary>
      {/* Phones: the button sits at the start of its row, so the panel opens to the right. */}
      <div className="absolute left-0 top-12 z-20 w-80 max-w-[calc(100vw-2rem)] space-y-2 rounded-xl border border-line bg-white p-4 shadow-[0_12px_32px_rgba(11,18,32,.14)] sm:left-auto sm:right-0">
        <h3 className="text-sm font-semibold">Sync to your calendar</h3>
        <p className="text-xs text-muted">Shows this calendar in Outlook, Google or Apple Calendar. It updates by itself.</p>
        {SYNC_PROVIDERS.map((provider) =>
          providerEnv(provider, process.env) ? (
            <form key={provider} action={startConnectAction}>
              <input type="hidden" name="provider" value={provider} />
              <Button type="submit" variant="secondary" className="w-full justify-start">
                <ProviderMark provider={provider} /> Connect {PROVIDER_LABEL[provider]} calendar
              </Button>
            </form>
          ) : null,
        )}
        <Link href="/editorial/sync#subscribe" className="flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          <span aria-hidden>🔗</span> Get a subscribe link
        </Link>
        <p className="text-xs text-muted">The link works in any calendar app. Keep it private: anyone with it can see these dates.</p>
        <Link href="/editorial/sync" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
          See and manage your syncs
        </Link>
      </div>
    </details>
  );
}
