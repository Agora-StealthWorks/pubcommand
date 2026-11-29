import { isGloballyDisabled, nichesWithOwnDefaults, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { readDefaultAppsByNiche, readDefaultAppsSetting, readDisabledApps } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { AppCardTile } from "@/components/app-card";
import { DefaultAppsForm } from "@/components/default-apps-form";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { loadAppCardSettings } from "@/features/app-cards/store";
import { appCardImage, cardableApps, cardOnDashboard, sortByCardPosition } from "@/lib/apps";
import { readSession, readStaff } from "@/lib/auth";
import { moveAppCard, removeAppCardImage, saveAppCardDetails, uploadAppCardImage } from "@/server/app-card-actions";
import { saveDefaultApps, setAppGloballyDisabled } from "@/server/platform-actions";

export const metadata = { title: "Apps" };

type Tab = "apps" | "defaults";

/**
 * Admin → Apps. Tab "Apps": every app with its dashboard card, switched on or off for every
 * organization, and Configure for the card (name, image, on the dashboard, order).
 * Tab "Defaults by niche": the apps a new organization starts with, per niche.
 */
export default async function AppsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; configure?: string; error?: string; notice?: string }>;
}) {
  const query = await searchParams;
  const tab: Tab = query.tab === "defaults" ? "defaults" : "apps";
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) return <Denied title="Only staff who manage apps can open Apps" />;
  const [settings, disabled, defaultsByNiche, defaultsRaw] = await Promise.all([
    loadAppCardSettings(),
    readDisabledApps(),
    readDefaultAppsByNiche(),
    readDefaultAppsSetting(),
  ]);
  const apps = sortByCardPosition(cardableApps(), settings);
  const tabClass = (active: boolean) =>
    `inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${active ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"}`;

  return (
    <div>
      <PageHeader
        title="Apps"
        description="Which apps exist on PubCommand, how their dashboard cards look, and which apps a new organization starts with. An organization can use an app when it is on here, its plan or a staff override allows it, and the organization switched it on."
      />
      <Flash error={query.error} notice={query.notice} />
      <nav className="mb-4 flex gap-1 border-b border-line" aria-label="Apps settings">
        <Link href="/apps" className={tabClass(tab === "apps")} aria-current={tab === "apps" ? "page" : undefined}>
          Apps
        </Link>
        <Link href="/apps?tab=defaults" className={tabClass(tab === "defaults")} aria-current={tab === "defaults" ? "page" : undefined}>
          Defaults by niche
        </Link>
      </nav>

      {tab === "defaults" ? (
        <DefaultAppsForm
          modules={moduleRegistry
            .all()
            .filter((manifest) => manifest.id !== "settings" && manifest.id !== "example")
            .map((manifest) => ({ id: manifest.id, name: settings[manifest.id]?.name?.trim() || manifest.name }))}
          byNiche={defaultsByNiche}
          ownLists={nichesWithOwnDefaults(defaultsRaw)}
          disabled={disabled}
          canEdit
          action={saveDefaultApps}
        />
      ) : (
        <ol className="space-y-3">
          {apps.map((app, index) => {
            const setting = settings[app.moduleId] ?? null;
            const on = cardOnDashboard(app.moduleId, setting);
            const off = isGloballyDisabled(app.moduleId, disabled);
            const name = setting?.name?.trim() || app.name;
            const image = appCardImage(app.moduleId, setting);
            return (
              <li key={app.moduleId} id={`card-${app.moduleId}`} className="grid min-w-0 scroll-mt-4 gap-4 rounded-xl border border-line bg-white p-4 md:grid-cols-[12rem_minmax(0,1fr)]">
                <div className={`overflow-hidden rounded-xl border border-line ${on && !off ? "" : "opacity-50"}`} aria-hidden>
                  <AppCardTile moduleId={app.moduleId} name={name} image={image} />
                </div>
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-muted">#{index + 1}</span>
                    <h2 className="text-base font-semibold">{name}</h2>
                    {name !== app.name ? <span className="text-xs text-muted">({app.name})</span> : null}
                    {app.builtIn ? null : <span className="rounded-full bg-[#f4f3ff] px-2 py-0.5 text-xs font-medium text-[#5925dc]">New app</span>}
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${off ? "bg-[#fef3f2] text-[#b42318]" : "bg-[#ecfdf3] text-[#067647]"}`}>
                      {off ? "Off for everyone" : "Available"}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${on ? "bg-[#eff8ff] text-[#175cd3]" : "bg-canvas text-muted"}`}>{on ? "On dashboards" : "Off dashboards"}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <form action={setAppGloballyDisabled}>
                      <input type="hidden" name="moduleId" value={app.moduleId} />
                      <input type="hidden" name="disabled" value={off ? "0" : "1"} />
                      <Button type="submit" variant={off ? "primary" : "secondary"} className="w-full sm:w-auto">
                        {off ? "Turn on for everyone" : "Turn off for everyone"}
                      </Button>
                    </form>
                    <p className="text-xs text-muted">
                      {off ? "No organization can open it, whatever its plan or switches say." : "Organizations get it through their plan or a staff override, then switch it on or off themselves."}
                    </p>
                  </div>

                  <details className="rounded-md border border-line" open={query.configure === app.moduleId}>
                    <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Configure</summary>
                    <div className="space-y-3 border-t border-line p-3">
                      <form action={saveAppCardDetails} className="flex flex-wrap items-end gap-3">
                        <input type="hidden" name="moduleId" value={app.moduleId} />
                        <label className="block min-w-0 flex-1 text-sm font-medium" htmlFor={`name-${app.moduleId}`}>
                          Card name
                          <input
                            id={`name-${app.moduleId}`}
                            name="name"
                            defaultValue={name}
                            placeholder={app.name}
                            maxLength={60}
                            className="mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-base sm:text-sm"
                          />
                        </label>
                        <label className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line px-3 text-sm" htmlFor={`on-${app.moduleId}`}>
                          <input id={`on-${app.moduleId}`} type="checkbox" name="onDashboard" defaultChecked={on} className="h-5 w-5" />
                          On the dashboard
                        </label>
                        <Button type="submit" className="w-full sm:w-auto">
                          Save
                        </Button>
                      </form>

                      <div className="flex flex-wrap items-center gap-2">
                        <form action={uploadAppCardImage} className="flex min-w-0 flex-wrap items-center gap-2">
                          <input type="hidden" name="moduleId" value={app.moduleId} />
                          <label className="sr-only" htmlFor={`image-${app.moduleId}`}>
                            Card image for {app.name}
                          </label>
                          <input
                            id={`image-${app.moduleId}`}
                            name="image"
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            required
                            className="block min-w-0 max-w-full text-sm file:mr-2 file:min-h-11 file:rounded-md file:border-0 file:bg-canvas file:px-3 file:text-sm"
                          />
                          <Button type="submit" variant="secondary">
                            Upload image
                          </Button>
                        </form>
                        {setting?.imageVersion ? (
                          <form action={removeAppCardImage}>
                            <input type="hidden" name="moduleId" value={app.moduleId} />
                            <Button type="submit" variant="ghost">
                              Remove upload
                            </Button>
                          </form>
                        ) : null}
                        <div className="ml-auto flex gap-1">
                          {(["up", "down"] as const).map((direction) => (
                            <form key={direction} action={moveAppCard}>
                              <input type="hidden" name="moduleId" value={app.moduleId} />
                              <input type="hidden" name="direction" value={direction} />
                              <Button
                                type="submit"
                                variant="secondary"
                                disabled={direction === "up" ? index === 0 : index === apps.length - 1}
                                aria-label={`Move ${name} ${direction}`}
                                className="w-11 px-0"
                              >
                                {direction === "up" ? "↑" : "↓"}
                              </Button>
                            </form>
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-muted">
                        {setting?.imageVersion ? "Uploaded image. " : image ? "Default image. " : "Built-in drawing (no image yet). "}
                        Images: PNG, JPEG or WebP, 2 MB at most, 2:1 (1200 × 600, or 2400 × 1200 for sharp screens). Other shapes are cropped to fit. Names here also show in the sidebar.
                      </p>
                    </div>
                  </details>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
