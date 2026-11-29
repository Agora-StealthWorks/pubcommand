import { buildSiteUrl, isAgentEmail } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/brand";
import { connectExtension, denyExtension } from "@/features/extension/actions";
import { extensionRedirect, extensionState } from "@/features/extension/connect";
import { extensionWorkspaces } from "@/features/extension/workspaces";
import { readSession, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

/**
 * Chrome's sign-in window for the PubCommand Extension opens here. The person
 * logs in to PubCommand (the login page first when signed out), sees which
 * organizations the extension will be able to work in, and connects.
 */
export default async function ConnectExtensionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const request = await currentRequest();
  const auth = await readSession();
  if (!auth.user || isAgentEmail(auth.user.email)) {
    const here = `${request.origin}${request.pathname}${request.search}`;
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login", search: `?next=${encodeURIComponent(here)}` }));
  }
  const redirectUri = extensionRedirect(query.redirect_uri);
  const state = extensionState(query.state);
  if (!redirectUri || !state) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-xl font-semibold">Cannot connect</h1>
        <p className="mt-2 text-sm text-muted">This sign-in link did not come from the PubCommand Extension. Click “Sign in to PubCommand” in the extension.</p>
      </main>
    );
  }
  const workspaces = await extensionWorkspaces(auth.user.id);
  const hidden = (
    <>
      <input type="hidden" name="redirect_uri" value={redirectUri} />
      <input type="hidden" name="state" value={state} />
    </>
  );
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-12">
      <BrandLogo className="h-8 w-auto" />
      <div className="mt-6 rounded-xl border border-line bg-white p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">PubCommand Extension</p>
        <h1 className="mt-1 text-xl font-semibold">Connect the extension to your account</h1>
        <p className="pc-break mt-2 text-sm text-muted">Signed in as {auth.user.email}. The extension will work as you, only where you have access.</p>
        {workspaces.length ? (
          <>
            <p className="mt-4 text-sm font-semibold">It will be able to work in:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {workspaces.map((workspace) => (
                <li key={workspace.organizationId} className="pc-break">
                  {workspace.organizationName}
                  <span className="text-muted"> · {workspace.brands.map((brand) => brand.name).join(", ")}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-4 rounded-md border border-line bg-canvas px-3 py-2 text-sm text-muted">
            None of your organizations has a feature the extension can use yet (VidRipper needs iSpy and permission to change it). You can still connect; it will show them once you have access.
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <form action={connectExtension}>
            {hidden}
            <Button type="submit">Connect</Button>
          </form>
          <form action={denyExtension}>
            {hidden}
            <Button type="submit" variant="secondary">
              Cancel
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
