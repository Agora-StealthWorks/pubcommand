import Link from "next/link";
import type { ReactNode } from "react";
import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { saveBrandTopBarAction, saveThemeAction } from "./actions";
import type { RemoteTheme } from "./client";
import { ThemeColours } from "./theme-colours";
import { ThemePreview } from "./theme-preview";
import { TopBarFields } from "./top-bar-form";
import { UnsavedGuard } from "./unsaved-guard";
import { LOGO_HEIGHT, THEME_FIELDS, roomsAt, type ThemeField, type TopBar } from "../../../../../modules/rooms/rooms";

const FORM_ID = "theme-editor";

const IMAGE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml";

/** "Used by 3 rooms" / "Not used by any room yet". */
export function usedByLabel(count: number): string {
  return count === 0 ? "Not used by any room yet" : `Used by ${count} room${count === 1 ? "" : "s"}`;
}

/**
 * The theme editor, used by a room's Branding tab (`target.roomId`) and by Live Rooms → Themes
 * (`target.themeId`). Sections: Logo, Colours, Background, Fonts, Disclosure, then the brand-wide
 * Top bar. A live preview of the unsaved form sits beside it.
 */
export function ThemeEditor({
  theme,
  target,
  brandName,
  usedBy,
  canWrite,
  roomsOrigin,
  topBar,
  topBarNote,
  notice,
}: {
  theme: RemoteTheme;
  target: { roomId: string } | { themeId: string };
  brandName: string;
  usedBy: number;
  canWrite: boolean;
  /** The Webinar Rooms site (preview frame and logos saved as a /path). */
  roomsOrigin: string;
  topBar: TopBar;
  topBarNote?: ReactNode;
  notice?: ReactNode;
}) {
  const raw = theme as unknown as Record<string, unknown>;
  const value = (key: string) => {
    const v = raw[key];
    return typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
  };
  // Images saved as a /path are served by Webinar Rooms itself.
  const image = (key: string) => (value(key).startsWith("/") ? roomsAt(roomsOrigin, value(key)) : value(key));
  const hidden = "roomId" in target ? <input type="hidden" name="roomId" value={target.roomId} /> : <input type="hidden" name="themeId" value={target.themeId} />;
  const disabled = !canWrite;
  const fields = (group: ThemeField["group"]) => THEME_FIELDS.filter((f) => f.group === group);

  const renderField = (field: ThemeField) => (
    <div key={field.key} className="space-y-1.5">
      <Label htmlFor={`t-${field.key}`}>{field.label}</Label>
      {field.kind === "size" || field.kind === "percent" ? (
        <div className="flex items-center gap-2">
          <Input
            id={`t-${field.key}`}
            name={field.key}
            type="number"
            inputMode="numeric"
            required
            min={field.min}
            max={field.max}
            step={field.kind === "percent" ? 5 : 1}
            defaultValue={value(field.key) || field.fallback}
            className="w-28"
          />
          <span className="text-sm text-muted">{field.kind === "percent" ? "%" : "px"}</span>
        </div>
      ) : field.kind === "toggle" ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="hidden" name={`${field.key}Shown`} value="1" />
          <input id={`t-${field.key}`} type="checkbox" name={field.key} defaultChecked={(value(field.key) || field.fallback) === "true"} className="h-4 w-4" />
          Yes
        </label>
      ) : field.kind === "image" ? (
        <div className="space-y-2">
          {field.link ? (
            <Input id={`t-${field.key}`} name={field.key} inputMode="url" maxLength={2000} placeholder="https://" defaultValue={value(field.key)} />
          ) : value(field.key) ? (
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
          <input
            id={field.link ? `t-${field.key}-file` : `t-${field.key}`}
            aria-label={field.link ? `Upload a ${field.label.toLowerCase()}` : undefined}
            name={`${field.key}File`}
            type="file"
            accept={IMAGE_TYPES}
            className="block w-full text-sm"
          />
        </div>
      ) : field.kind === "text" ? (
        <Textarea id={`t-${field.key}`} name={field.key} rows={4} maxLength={5000} defaultValue={value(field.key)} />
      ) : (
        <Input id={`t-${field.key}`} name={field.key} maxLength={60} placeholder={field.fallback} defaultValue={value(field.key)} />
      )}
      {field.help ? <p className="text-xs text-muted">{field.help}</p> : null}
    </div>
  );

  const section = (title: string, body: ReactNode, note?: ReactNode) => (
    <div className="space-y-3 border-t border-line pt-4">
      <h3 className="text-base font-semibold">{title}</h3>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {body}
    </div>
  );

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
      <UnsavedGuard />
      <div className="min-w-0 space-y-4">
        <form id={FORM_ID} action={saveThemeAction} className="space-y-5 rounded-xl border border-line bg-white p-4 sm:p-5">
          {hidden}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-canvas px-2.5 py-0.5 font-medium">{usedByLabel(usedBy)}</span>
            {usedBy > 1 ? <span className="text-muted">Saving changes every room that uses this theme.</span> : null}
          </div>
          {notice}
          <fieldset disabled={disabled} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="t-name">Theme name</Label>
              <Input id="t-name" name="name" required maxLength={120} defaultValue={theme.name} />
            </div>
            {section("Logo", <div className="space-y-3">{fields("logo").map(renderField)}</div>, "Upload PNG, JPG, WebP, GIF or SVG (up to 5 MB). A new file replaces the old one when you save.")}
            {section("Colours", <ThemeColours initial={Object.fromEntries(fields("colours").map((f) => [f.key, value(f.key)]))} />, "Pick a starting set, then change any colour.")}
            {section(
              "Background",
              <div className="space-y-3">{fields("background").map(renderField)}</div>,
              "Optional. Without a picture the page is the plain main background colour.",
            )}
            {section("Fonts", <div className="space-y-3">{fields("fonts").map(renderField)}</div>)}
            {section("Disclosure", <div className="space-y-3">{fields("disclosure").map(renderField)}</div>)}
          </fieldset>
          {disabled ? (
            <p className="text-sm text-muted">You can look but not change this theme.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Save theme</Button>
              <Button type="submit" name="intent" value="brand" variant="secondary" formNoValidate>
                Reset to {brandName}&apos;s branding
              </Button>
            </div>
          )}
          <p className="text-xs text-muted">
            Reset takes the brand&apos;s colours, fonts, logos and footer text from Settings → Brands → Brand defaults (or the organization&apos;s colour), so the theme matches
            the rest of the brand. Logo size goes back to {LOGO_HEIGHT.fallback} px and the background picture is removed.
          </p>
        </form>

        <form id="top-bar" action={saveBrandTopBarAction} className="scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
          {hidden}
          <div>
            <h3 className="text-base font-semibold">Top bar</h3>
            <p className="text-xs text-muted">
              Links in the header of every {brandName} room, beside the logo. Saving here changes all of {brandName}&apos;s themes and rooms. {topBarNote}
            </p>
          </div>
          <fieldset disabled={disabled} className="min-w-0">
            <TopBarFields bar={topBar} idPrefix="brand-tb" profileMenu />
          </fieldset>
          {disabled ? null : <Button type="submit">Save top bar</Button>}
        </form>
        <p className="text-sm">
          <Link href="/rooms/themes" className="text-accent hover:underline">
            All of {brandName}&apos;s themes
          </Link>
        </p>
      </div>
      <aside className="min-w-0 xl:sticky xl:top-4">
        <ThemePreview formId={FORM_ID} roomsOrigin={roomsOrigin} themeId={theme.id} />
      </aside>
    </div>
  );
}
