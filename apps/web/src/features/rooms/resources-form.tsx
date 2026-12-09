import { Button, Input, Label } from "@pubcommand/ui";
import { RESOURCES_MAX, type RoomMode } from "../../../../../modules/rooms/rooms";
import { saveResourcesAction } from "./actions";
import type { RemoteRoom } from "./client";

/**
 * Room Settings → Resources: cards under the video (Live + chat, Live only, Evergreen). One form:
 * edit any card, fill a blank row to add one, tick Remove, or move a card with ↑/↓ (which also saves).
 */
export function ResourcesForm({ room, mode, disabled }: { room: RemoteRoom; mode: RoomMode; disabled: boolean }) {
  if (mode === "COMMUNITY") return null;
  const saved = room.resources ?? [];
  const blanks = Math.max(0, Math.min(2, RESOURCES_MAX - saved.length));
  const rows = [...saved, ...Array.from({ length: blanks }, () => ({ title: "", body: "", url: "" }))];
  return (
    <form id="resources" action={saveResourcesAction} className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
      <input type="hidden" name="roomId" value={room.id} />
      <div>
        <h3 className="text-base font-semibold">Resources</h3>
        <p className="text-xs text-muted">Cards under the video: a title, a short description and a link. Up to {RESOURCES_MAX}. Fill a blank row to add one.</p>
      </div>
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        {rows.map((r, i) => {
          const isSaved = i < saved.length;
          return (
            <div key={i} className="space-y-2 rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{isSaved ? `Card ${i + 1}` : "New card"}</p>
                {isSaved ? (
                  <div className="flex items-center gap-1">
                    <Button type="submit" name="move" value={`${i}:up`} size="sm" variant="secondary" disabled={i === 0} aria-label={`Move card ${i + 1} up`}>
                      ↑
                    </Button>
                    <Button type="submit" name="move" value={`${i}:down`} size="sm" variant="secondary" disabled={i === saved.length - 1} aria-label={`Move card ${i + 1} down`}>
                      ↓
                    </Button>
                    <label className="ml-2 flex min-h-9 items-center gap-1.5 text-sm">
                      <input type="checkbox" name="resRemove" value={i} className="h-4 w-4" />
                      Remove
                    </label>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={`res-t-${i}`}>Title</Label>
                  <Input id={`res-t-${i}`} name="resTitle" maxLength={120} defaultValue={r.title} placeholder="Free report" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`res-u-${i}`}>Link</Label>
                  <Input id={`res-u-${i}`} name="resUrl" type="url" maxLength={2000} defaultValue={r.url} placeholder="https://…" />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`res-b-${i}`}>Short description</Label>
                  <Input id={`res-b-${i}`} name="resBody" maxLength={300} defaultValue={r.body} />
                </div>
              </div>
            </div>
          );
        })}
      </fieldset>
      {disabled ? null : <Button type="submit">Save resources</Button>}
    </form>
  );
}
