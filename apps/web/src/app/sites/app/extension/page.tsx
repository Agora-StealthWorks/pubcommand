import { Button } from "@pubcommand/ui";
import { BrandLogo } from "@/components/brand";
import { Flash } from "@/components/ui";
import { signOutExtensionEverywhere } from "@/features/extension/actions";
import { EXTENSION_NAME, EXTENSION_VERSION } from "@/features/extension/package";
import { activeExtensionSignIns } from "@/features/extension/tokens";
import { readSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** app.<root>/extension: download and install the PubCommand Extension. */
export default async function ExtensionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const auth = await readSession();
  const signIns = auth.user ? await activeExtensionSignIns(auth.user.id) : null;
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
      <BrandLogo className="h-8 w-auto" />
      <h1 className="mt-6 text-2xl font-semibold">{EXTENSION_NAME}</h1>
      <p className="mt-1 text-sm text-muted">
        PubCommand in Chrome. Sign in once and work in any of your organizations. Today: VidRipper (capture a promo video, its page and headline from the page you are on, even
        protected pages). More features will arrive in the same extension.
      </p>
      <div className="mt-4">
        <Flash error={query.error} notice={query.notice} />
      </div>
      <section className="mt-4 rounded-xl border border-line bg-white p-5">
        <p className="font-semibold">1. Download and unzip</p>
        <a href="/api/extension/download" className="mt-2 inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white">
          Download the extension (.zip, v{EXTENSION_VERSION})
        </a>
        <p className="mt-2 text-sm text-muted">
          Unzip it. Keep the <code>pubcommand-extension</code> folder somewhere permanent (e.g. Documents); Chrome loads it from there.
        </p>
        <p className="mt-5 font-semibold">2. Load it into Chrome</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
          <li>
            Open <code>chrome://extensions</code> and turn on <strong>Developer mode</strong> (top right).
          </li>
          <li>
            Click <strong>Load unpacked</strong> and choose the <code>pubcommand-extension</code> folder.
          </li>
          <li>Pin “PubCommand Extension” from the puzzle-piece menu so its button is always visible.</li>
        </ol>
        <p className="mt-5 font-semibold">3. Sign in and use it</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
          <li>Click the PubCommand button, then “Sign in to PubCommand”, and connect.</li>
          <li>Pick the organization and brand (it remembers your choice).</li>
          <li>VidRipper: open a promo page and click “Capture this page&apos;s video”, or paste a link. The video opens in PubCommand.</li>
        </ol>
        <p className="mt-4 text-xs text-muted">To update: download again, replace the folder&apos;s files and click reload on its card in chrome://extensions.</p>
      </section>
      {signIns?.count ? (
        <form action={signOutExtensionEverywhere} className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>
            Signed in on {signIns.count} browser{signIns.count === 1 ? "" : "s"}.
          </span>
          <Button type="submit" variant="secondary" size="sm">
            Sign out everywhere
          </Button>
        </form>
      ) : null}
    </main>
  );
}
