import { Button, Input, Label } from "@pubcommand/ui";
import { TOP_BAR_MAX_CHILDREN, TOP_BAR_MAX_LINKS, TOP_BAR_SHOW, TOP_BAR_SHOW_LABELS, type TopBar, type TopBarChild, type TopBarLink } from "../../../../../modules/rooms/rooms";

const BLANK_CHILD: TopBarChild = { label: "", url: "", newTab: false };
const BLANK_LINK: TopBarLink = { ...BLANK_CHILD, show: "all", children: [] };

/**
 * The top bar editor (Branding → Top bar, and a room's own links in Settings). Server-rendered with
 * blank rows: fill a blank row to add a link or a menu item, tick Remove, or move one with ↑/↓
 * (which also saves). Field names match parseTopBar in modules/rooms/rooms.ts.
 */
export function TopBarFields({ bar, idPrefix, profileMenu }: { bar: TopBar; idPrefix: string; profileMenu: boolean }) {
  const links = [...bar.links, ...(bar.links.length < TOP_BAR_MAX_LINKS ? [BLANK_LINK] : [])];
  return (
    <div className="min-w-0 space-y-3">
      {/* Enter in a box saves (the first submit button is the default), instead of pressing a ↑/↓ move. */}
      <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
        Save
      </button>
      <p className="text-xs text-muted">
        Up to {TOP_BAR_MAX_LINKS} links, each with up to {TOP_BAR_MAX_CHILDREN} menu items. Links start with https:// or are a path on the rooms site, like /live/other-room. Fill a blank row to add one.
      </p>
      {links.map((link, i) => {
        const saved = i < bar.links.length;
        const kids = [...link.children, ...Array.from({ length: Math.min(saved ? 1 : 2, TOP_BAR_MAX_CHILDREN - link.children.length) }, () => BLANK_CHILD)];
        const id = `${idPrefix}-${i}`;
        return (
          <div key={i} className="min-w-0 space-y-2 rounded-lg border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{saved ? `Link ${i + 1}` : "New link"}</p>
              {saved ? (
                <div className="flex items-center gap-1">
                  <Button type="submit" name="tbMove" value={`${i}:up`} size="sm" variant="secondary" disabled={i === 0} aria-label={`Move link ${i + 1} up`}>
                    ↑
                  </Button>
                  <Button type="submit" name="tbMove" value={`${i}:down`} size="sm" variant="secondary" disabled={i === bar.links.length - 1} aria-label={`Move link ${i + 1} down`}>
                    ↓
                  </Button>
                  <label className="ml-2 flex min-h-9 items-center gap-1.5 text-sm">
                    <input type="checkbox" name={`tbRemove.${i}`} className="h-4 w-4" />
                    Remove
                  </label>
                </div>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
              <div className="space-y-1">
                <Label htmlFor={`${id}-l`}>Label</Label>
                <Input id={`${id}-l`} name={`tbLabel.${i}`} maxLength={40} defaultValue={link.label} placeholder="Our newsletters" />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${id}-u`}>Link</Label>
                <Input id={`${id}-u`} name={`tbUrl.${i}`} maxLength={2000} defaultValue={link.url} placeholder="https://… or /live/room" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <label className="flex min-h-9 items-center gap-2 text-sm">
                Who sees it
                <select name={`tbShow.${i}`} defaultValue={link.show} className="pc-control">
                  {TOP_BAR_SHOW.map((s) => (
                    <option key={s} value={s}>
                      {TOP_BAR_SHOW_LABELS[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name={`tbNewTab.${i}`} defaultChecked={link.newTab} className="h-4 w-4" />
                Open in a new tab
              </label>
            </div>
            <details className="rounded-md bg-canvas p-2" open={link.children.length > 0}>
              <summary className="min-h-9 cursor-pointer content-center text-sm text-muted">
                Drop-down menu ({link.children.length} item{link.children.length === 1 ? "" : "s"})
              </summary>
              <div className="mt-2 space-y-2">
                {kids.map((kid, j) => {
                  const kidSaved = j < link.children.length;
                  const kidId = `${id}-${j}`;
                  return (
                    <div key={j} className="flex min-w-0 flex-wrap items-end gap-2">
                      <div className="min-w-32 flex-1 space-y-1">
                        <Label htmlFor={`${kidId}-l`}>{kidSaved ? `Item ${j + 1}` : "New item"}</Label>
                        <Input id={`${kidId}-l`} name={`tbLabel.${i}.${j}`} maxLength={40} defaultValue={kid.label} />
                      </div>
                      <div className="min-w-48 flex-[2] space-y-1">
                        <Label htmlFor={`${kidId}-u`}>Link</Label>
                        <Input id={`${kidId}-u`} name={`tbUrl.${i}.${j}`} maxLength={2000} defaultValue={kid.url} placeholder="https://…" />
                      </div>
                      <label className="flex min-h-11 items-center gap-1.5 text-sm">
                        <input type="checkbox" name={`tbNewTab.${i}.${j}`} defaultChecked={kid.newTab} className="h-4 w-4" />
                        New tab
                      </label>
                      {kidSaved ? (
                        <div className="flex items-center gap-1">
                          <Button type="submit" name="tbMove" value={`${i}.${j}:up`} size="sm" variant="secondary" disabled={j === 0} aria-label={`Move item ${j + 1} up`}>
                            ↑
                          </Button>
                          <Button type="submit" name="tbMove" value={`${i}.${j}:down`} size="sm" variant="secondary" disabled={j === link.children.length - 1} aria-label={`Move item ${j + 1} down`}>
                            ↓
                          </Button>
                          <label className="ml-1 flex min-h-9 items-center gap-1.5 text-sm">
                            <input type="checkbox" name={`tbRemove.${i}.${j}`} className="h-4 w-4" />
                            Remove
                          </label>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </details>
          </div>
        );
      })}
      <div className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1fr_2fr]">
        <p className="text-sm font-semibold sm:col-span-2">Button on the right (optional)</p>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-bl`}>Button text</Label>
          <Input id={`${idPrefix}-bl`} name="tbButtonLabel" maxLength={30} defaultValue={bar.button?.label ?? ""} placeholder="Join now" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-bu`}>Button link</Label>
          <Input id={`${idPrefix}-bu`} name="tbButtonUrl" maxLength={2000} defaultValue={bar.button?.url ?? ""} placeholder="https://…" />
        </div>
        <p className="text-xs text-muted sm:col-span-2">Clear both boxes to remove the button.</p>
      </div>
      {profileMenu ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="tbProfileMenu" defaultChecked={bar.profileMenu} className="h-4 w-4" />
          Show the viewer&apos;s profile menu (their name, photo and sign out)
        </label>
      ) : null}
    </div>
  );
}
