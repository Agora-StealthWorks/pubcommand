import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Input, Label } from "@pubcommand/ui";
import { Denied, Flash } from "@/components/ui";
import { createThemeAction, deleteThemeAction, duplicateThemeAction, renameThemeAction } from "@/features/rooms/actions";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandThemes } from "@/features/rooms/server";
import { usedByLabel } from "@/features/rooms/theme-editor";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { themeUsage } from "../../../../../../../../../modules/rooms/rooms";

/** Live Rooms → Themes: the brand's room looks. A room uses one (Settings → General → Theme). */
export default async function RoomThemesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    const [themes, rooms] = await Promise.all([brandThemes(api, ctx.brand.id), api.listRooms(ctx.brand.id)]);
    data = { themes: [...themes].sort((a, b) => a.name.localeCompare(b.name)), rooms };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { themes, rooms } = data;
  const usage = themeUsage(rooms);
  const roomNames = (themeId: string) => rooms.filter((r) => r.themeId === themeId).map((r) => r.title);
  const canWrite = access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-2xl text-sm text-muted">
        A theme is a room look: logo, colours, background picture, fonts and disclosure. Several rooms can share one, so changing it changes all of them. Pick a room&apos;s theme in its
        Settings → General → Theme. The top bar and chat rules are the same on all of {ctx.brand.name}&apos;s themes.
      </p>
      {themes.length === 0 ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">No themes for {ctx.brand.name} yet. A new room gets one.</div> : null}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {themes.map((theme) => {
          const used = usage.get(theme.id) ?? 0;
          const names = roomNames(theme.id);
          return (
            <li key={theme.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-white">
              <div className="flex h-20" aria-hidden="true" style={{ background: theme.colorPrimary }}>
                <div className="flex flex-1 items-end gap-1.5 p-3">
                  {[theme.colorAccent, theme.colorPanel, theme.colorSurface, theme.colorText].map((c, i) => (
                    <span key={i} className="h-6 w-6 rounded-full border border-white/40" style={{ background: c }} />
                  ))}
                </div>
                {theme.backgroundImageUrl ? <span className="m-3 self-start rounded bg-black/40 px-1.5 py-0.5 text-[11px] text-white">Picture</span> : null}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="min-w-0">
                  <Link href={`/rooms/themes/${theme.id}`} className="font-semibold text-ink [overflow-wrap:anywhere] hover:text-accent hover:underline">
                    {theme.name}
                  </Link>
                  <p className="text-xs text-muted" title={names.join(", ") || undefined}>
                    {usedByLabel(used)}
                    {names.length ? `: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}` : ""}
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link href={`/rooms/themes/${theme.id}`} className="inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-sm font-medium text-white hover:opacity-90">
                    {canWrite ? "Edit" : "View"}
                  </Link>
                  {canWrite ? (
                    <form action={duplicateThemeAction}>
                      <input type="hidden" name="themeId" value={theme.id} />
                      <Button type="submit" variant="secondary" size="sm">
                        Duplicate
                      </Button>
                    </form>
                  ) : null}
                </div>
                {canWrite ? (
                  <div className="space-y-2 border-t border-line pt-3">
                    <details>
                      <summary className="min-h-9 cursor-pointer text-sm text-accent">Rename</summary>
                      <form action={renameThemeAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="themeId" value={theme.id} />
                        <div className="min-w-0 flex-1 space-y-1">
                          <Label htmlFor={`rename-${theme.id}`} className="sr-only">
                            New name
                          </Label>
                          <Input id={`rename-${theme.id}`} name="name" required maxLength={120} defaultValue={theme.name} />
                        </div>
                        <Button type="submit" size="sm">
                          Save name
                        </Button>
                      </form>
                    </details>
                    {used > 0 ? (
                      <p className="text-xs text-muted">Delete: pick another theme for its rooms first.</p>
                    ) : (
                      <details>
                        <summary className="min-h-9 cursor-pointer text-sm text-[#b42318]">Delete</summary>
                        <form action={deleteThemeAction} className="mt-2 space-y-2">
                          <input type="hidden" name="themeId" value={theme.id} />
                          <p className="text-xs text-muted">No room uses this theme. Deleting it can&apos;t be undone.</p>
                          <Button type="submit" variant="danger" size="sm">
                            Delete theme
                          </Button>
                        </form>
                      </details>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {canWrite ? (
        <form action={createThemeAction} className="max-w-xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">New theme</h2>
          <p className="text-xs text-muted">Starts in {ctx.brand.name}&apos;s look (Settings → Brands → Brand defaults), with the brand&apos;s top bar and chat rules.</p>
          <div className="space-y-1.5">
            <Label htmlFor="new-theme-name">Name</Label>
            <Input id="new-theme-name" name="name" required maxLength={120} placeholder="Evening show" />
          </div>
          <Button type="submit">New theme</Button>
        </form>
      ) : null}
    </div>
  );
}
