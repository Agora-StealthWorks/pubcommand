import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { PROVIDER_LABEL, providerEnv, SYNC_PROVIDERS } from "../../../../../../modules/editorial/sync-providers";
import { createFeedLinkAction, startConnectAction } from "./actions";
import { readableBrands } from "./entries";
import { FeedLinkForm } from "./feed-link-form";
import { listFeedTokens } from "./feed-tokens";
import { ProviderMark } from "./provider-mark";

/**
 * The Calendar's "Sync" button: a small panel that makes the subscribe link on the spot for the current brand, and
 * connects Outlook / Google where the platform has them set up.
 */
export async function SyncButton({ organizationId, userId, brand }: { organizationId: string; userId: string; brand: { id: string; name: string } }) {
  const [brands, tokens] = await Promise.all([readableBrands(organizationId, userId), listFeedTokens(organizationId, userId)]);
  const providers = SYNC_PROVIDERS.filter((provider) => providerEnv(provider, process.env));
  return (
    <details className="relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <span aria-hidden>⟳</span> Sync
      </summary>
      {/* Phones: the button sits at the start of its row, so the panel opens to the right. */}
      <div className="absolute left-0 top-12 z-20 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-line bg-white p-4 shadow-[0_12px_32px_rgba(11,18,32,.14)] sm:left-auto sm:right-0">
        <div>
          <h3 className="text-sm font-semibold">Sync to your calendar</h3>
          <p className="text-xs text-muted">Shows these dates in Outlook, Google or Apple Calendar. Keep the link private: anyone with it can see them.</p>
        </div>
        <FeedLinkForm action={createFeedLinkAction} brandName={brand.name} brandCount={brands.length} hasThis={tokens.some((t) => t.brandId === brand.id)} hasAll={tokens.some((t) => t.brandId === null)} />
        {providers.length ? (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs text-muted">Faster updates (within a minute):</p>
            {providers.map((provider) => (
              <form key={provider} action={startConnectAction}>
                <input type="hidden" name="provider" value={provider} />
                <Button type="submit" variant="secondary" className="w-full justify-start gap-2">
                  <ProviderMark provider={provider} /> Connect {PROVIDER_LABEL[provider]} calendar
                </Button>
              </form>
            ))}
          </div>
        ) : null}
        <Link href="/editorial/sync" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
          See and manage your syncs
        </Link>
      </div>
    </details>
  );
}
