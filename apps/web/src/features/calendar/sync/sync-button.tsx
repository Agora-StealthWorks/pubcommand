import Link from "next/link";
import { PROVIDER_LABEL, providerEnv, SYNC_PROVIDERS } from "../../../../../../modules/editorial/sync-providers";
import { startConnectAction } from "./actions";

/** The Calendar's "Sync" button: a small panel to connect Outlook / Google or get a subscribe link. */
export function SyncButton() {
  return (
    <details className="relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <span aria-hidden>⟳</span> Sync
      </summary>
      <div className="absolute right-0 top-12 z-20 w-80 space-y-2 rounded-xl border border-line bg-white p-4 shadow-[0_12px_32px_rgba(11,18,32,.14)]">
        <h3 className="text-sm font-semibold">Sync to your calendar</h3>
        <p className="text-xs text-muted">Shows this calendar in Outlook, Google or Apple Calendar. It updates by itself.</p>
        {SYNC_PROVIDERS.map((provider) =>
          providerEnv(provider, process.env) ? (
            <form key={provider} action={startConnectAction}>
              <input type="hidden" name="provider" value={provider} />
              <button type="submit" className="flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-white px-3 text-left text-sm font-semibold hover:bg-canvas">
                {provider === "microsoft" ? (
                  <span className="grid h-5 w-5 place-items-center rounded bg-[#0078d4] text-[11px] font-bold text-white">M</span>
                ) : (
                  <span className="grid h-5 w-5 place-items-center rounded border border-line bg-white text-[11px] font-extrabold text-[#4285f4]">G</span>
                )}
                Connect {PROVIDER_LABEL[provider]} calendar
              </button>
            </form>
          ) : null,
        )}
        <Link href="/editorial/sync" className="flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          <span aria-hidden>🔗</span> Get a subscribe link
        </Link>
        <p className="text-xs text-muted">
          The link works in any calendar app. Keep it private: anyone with it can see these dates.{" "}
          <Link href="/editorial/sync" className="font-semibold text-accent">
            Manage sync
          </Link>
        </p>
      </div>
    </details>
  );
}
