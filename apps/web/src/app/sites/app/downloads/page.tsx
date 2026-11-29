import { buildSiteUrl } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { AppHostBar } from "@/components/app-host-frame";
import { PageHeader } from "@/components/ui";
import { downloadItems } from "@/features/downloads/items";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { appHostLink } from "@/features/navigation/user-menu";
import { readSession, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

/** app.<root>/downloads (user menu → Downloads): every PubCommand download, from features/downloads/items.ts. */
export default async function DownloadsPage() {
  const auth = await readSession();
  const request = await currentRequest();
  if (!auth.user) {
    const next = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/downloads" });
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login", search: `?next=${encodeURIComponent(next)}` }));
  }
  const userMenu = await loadUserMenu(auth.user);
  const hosts = { rootDomain: rootDomain(), requestHost: request.host };
  const items = downloadItems();
  return (
    <>
      <AppHostBar userMenu={userMenu} />
      <main data-surface="app" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title="Downloads" description="Apps and tools that work with PubCommand." />
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.key} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-start">
              <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-canvas text-2xl">
                {item.icon}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="break-words font-semibold">
                  {item.name}
                  {item.version ? <span className="ml-2 text-xs font-normal text-muted">v{item.version}</span> : null}
                </h2>
                <p className="text-xs text-muted">{item.platform}</p>
                <p className="mt-1 text-sm">{item.description}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={appHostLink(hosts, item.href)} className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white">
                    How to install
                  </a>
                  {item.downloadHref ? (
                    <a href={item.downloadHref} className="inline-flex min-h-10 items-center rounded-md border border-line bg-white px-4 text-sm font-semibold">
                      {item.downloadLabel ?? "Download"}
                    </a>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
