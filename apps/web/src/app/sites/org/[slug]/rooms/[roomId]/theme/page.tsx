import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { HexColorInput } from "@/components/hex-color-input";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { saveBrandTopBarAction, saveThemeAction } from "@/features/rooms/actions";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, brandShared, brandTheme, brandThemes } from "@/features/rooms/server";
import { TopBarFields } from "@/features/rooms/top-bar-form";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { UnsavedGuard } from "@/features/rooms/unsaved-guard";
import { LOGO_HEIGHT, THEME_FIELDS, topBarModeOf, topBarOf } from "../../../../../../../../../../modules/rooms/rooms";

export default async function RoomThemePage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let data;
  try {
    const room = await brandRoom(api, roomId, ctx.brand.id);
    const [own, themes] = await Promise.all([brandTheme(api, room, ctx.brand.id), brandThemes(api, ctx.brand.id)]);
    data = { room, ...own, topBar: topBarOf(brandShared(themes).topBar) };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, theme, owned, topBar } = data;
  const roomBar = topBarModeOf(room.topBarMode);
  const value = (key: string) => {
    const v = (theme as unknown as Record<string, unknown>)[key];
    return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  };
  // Logos saved as a /path are served by Webinar Rooms itself.
  const image = (key: string) => (value(key).startsWith("/") ? `${roomsOrigin}${value(key)}` : value(key));
  const logoHeight = Number(value("logoHeight")) || LOGO_HEIGHT.fallback;
  const disabled = !access.can.write;
  const groups = [
    ["Logos", THEME_FIELDS.filter((f) => f.kind === "image" || f.kind === "size")],
    ["Colors", THEME_FIELDS.filter((f) => f.kind === "color")],
    ["Fonts", THEME_FIELDS.filter((f) => f.kind === "font")],
    ["Footer", THEME_FIELDS.filter((f) => f.kind === "text")],
  ] as const;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <UnsavedGuard />
      <section
        className="overflow-hidden rounded-xl border border-line"
        style={{ background: value("colorDeep"), color: value("colorText"), fontFamily: `"${value("fontBody")}", system-ui, sans-serif` }}
        aria-label="Preview"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ background: value("colorPrimary") }}>
          {value("logoUrl") ? (
            <img src={image("logoUrl")} alt="" className="w-auto max-w-[50%] object-contain" style={{ height: logoHeight }} />
          ) : (
            <span className="text-sm font-bold uppercase tracking-wide" style={{ fontFamily: `"${value("fontDisplay")}", sans-serif` }}>
              {ctx.brand.name}
            </span>
          )}
          <span className="rounded px-2 py-0.5 text-xs font-bold text-white" style={{ background: value("colorLive") }}>
            LIVE
          </span>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-[2fr_1fr]">
          <div className="space-y-2">
            <p className="text-lg [overflow-wrap:anywhere]" style={{ fontFamily: `"${value("fontEditorial")}", serif` }}>
              {room.title}
            </p>
            <div className="aspect-video rounded-lg" style={{ background: "#000" }} />
          </div>
          <div className="space-y-2 rounded-lg p-3 text-sm" style={{ background: value("colorPanel"), color: value("colorTextMuted") }}>
            <p>Ask a question…</p>
            <span className="inline-block rounded px-3 py-1.5 text-xs font-semibold" style={{ background: value("colorAccent"), color: value("colorPrimary") }}>
              Send
            </span>
          </div>
        </div>
        <div className="px-4 py-3 text-xs" style={{ background: value("colorSurface"), color: value("colorInk") }}>
          <span style={{ color: value("colorAccentOnLight") }}>Disclosure:</span> {value("disclosure") ? value("disclosure").slice(0, 160) : "None yet."}
        </div>
      </section>
      <p className="text-xs text-muted">The preview shows the saved theme. Rooms open in browsers repaint as soon as you save.</p>
      {owned ? null : <p className="text-xs text-muted">This theme was made outside PubCommand and may be shared. Saving gives this room its own copy for {ctx.brand.name}.</p>}

      <form action={saveThemeAction} className="max-w-3xl space-y-5 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <fieldset disabled={disabled} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="t-name">Theme name</Label>
            <Input id="t-name" name="name" required maxLength={120} defaultValue={theme.name} />
          </div>
          {groups.map(([title, fields]) => (
            <div key={title} className="space-y-3 border-t border-line pt-4">
              <h3 className="text-base font-semibold">{title}</h3>
              {title === "Logos" ? <p className="text-xs text-muted">Upload PNG, JPG, WebP, GIF or SVG (up to 5 MB). A new file replaces the old one when you save.</p> : null}
              <div className={title === "Colors" ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "space-y-3"}>
                {fields.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <Label htmlFor={`t-${field.key}`}>{field.label}</Label>
                    {field.kind === "color" ? (
                      <HexColorInput id={`t-${field.key}`} name={field.key} defaultValue={value(field.key) || field.fallback} label={field.label} />
                    ) : field.kind === "size" ? (
                      <div className="flex items-center gap-2">
                        <Input
                          id={`t-${field.key}`}
                          name={field.key}
                          type="number"
                          inputMode="numeric"
                          required
                          min={field.min}
                          max={field.max}
                          step={1}
                          defaultValue={value(field.key) || field.fallback}
                          className="w-28"
                        />
                        <span className="text-sm text-muted">px</span>
                      </div>
                    ) : field.kind === "image" ? (
                      <div className="space-y-2">
                        {value(field.key) ? (
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex rounded border border-line p-1" style={{ background: field.key === "logoLightUrl" ? "#ffffff" : value("colorPrimary") }}>
                              <img src={image(field.key)} alt="" className="h-10 w-auto max-w-48 object-contain" />
                            </span>
                            <label className="flex min-h-11 items-center gap-2 text-sm">
                              <input type="checkbox" name={`${field.key}Remove`} className="h-4 w-4" />
                              Remove
                            </label>
                          </div>
                        ) : (
                          <p className="text-xs text-muted">None yet.</p>
                        )}
                        <input id={`t-${field.key}`} name={`${field.key}File`} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="block w-full text-sm" />
                      </div>
                    ) : field.kind === "text" ? (
                      <Textarea id={`t-${field.key}`} name={field.key} rows={4} maxLength={5000} defaultValue={value(field.key)} />
                    ) : (
                      <Input
                        id={`t-${field.key}`}
                        name={field.key}
                        maxLength={60}
                        placeholder={field.fallback}
                        defaultValue={value(field.key)}
                      />
                    )}
                    {field.help ? <p className="text-xs text-muted">{field.help}</p> : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
        {disabled ? (
          <p className="text-sm text-muted">You can look but not change this theme.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Save theme</Button>
            <Button type="submit" name="intent" value="brand" variant="secondary" formNoValidate>
              Reset to {ctx.brand.name}&apos;s branding
            </Button>
          </div>
        )}
      </form>
      <p className="max-w-3xl text-xs text-muted">
        Reset takes the brand&apos;s colors, fonts, logos and footer text from Settings → Brands → Brand defaults (or the organization&apos;s color), so the room matches the rest of the brand. Logo size goes back to {LOGO_HEIGHT.fallback} px.
      </p>

      <form id="top-bar" action={saveBrandTopBarAction} className="max-w-3xl scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <div>
          <h3 className="text-base font-semibold">Top bar</h3>
          <p className="text-xs text-muted">
            Links in the header of every {ctx.brand.name} room, beside the logo. Saving here changes all of {ctx.brand.name}&apos;s rooms.{" "}
            {roomBar === "brand" ? "This room uses these links." : roomBar === "own" ? "This room uses its own links instead (Settings → Top bar)." : "This room shows no links (Settings → Top bar)."}
          </p>
        </div>
        <fieldset disabled={disabled} className="min-w-0">
          <TopBarFields bar={topBar} idPrefix="brand-tb" profileMenu />
        </fieldset>
        {disabled ? null : <Button type="submit">Save top bar</Button>}
      </form>
    </div>
  );
}
