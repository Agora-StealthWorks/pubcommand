import { Button, Input, Label } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { saveShortCodeAction } from "@/features/rooms/actions";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { LinkBuilder } from "@/features/rooms/link-builder";
import { apiErrorMessage, brandRoom } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { roomModeNow } from "../../../../../../../../../../modules/rooms/rooms";

/** Room → Links: links to paste into emails and pages, the short link, and personal links. */
export default async function RoomLinksPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let room;
  try {
    room = await brandRoom(api, roomId, ctx.brand.id);
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { mode, switchingTo } = roomModeNow(room);
  const evergreen = (switchingTo ?? mode) === "EVERGREEN";
  return (
    <div className="max-w-3xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold">Links</h3>
        <LinkBuilder origin={roomsOrigin} slug={room.slug} shortCode={room.shortCode ?? null} evergreen={evergreen} />
      </section>

      <form action={saveShortCodeAction} className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <input type="hidden" name="roomId" value={room.id} />
        <h3 className="text-base font-semibold">Short link</h3>
        <fieldset disabled={!access.can.write} className="flex min-w-0 flex-wrap items-end gap-2">
          <div className="min-w-[12rem] flex-1 space-y-1.5">
            <Label htmlFor="lk-code">Short word</Label>
            <p className="text-xs text-muted">{`${roomsOrigin.replace(/\/+$/, "")}/s/…`}</p>
            <Input id="lk-code" name="shortCode" maxLength={24} pattern="[A-Za-z0-9\-]{2,24}" placeholder="outlook" defaultValue={room.shortCode ?? ""} />
          </div>
          <Button type="submit" variant="secondary">
            Save short link
          </Button>
        </fieldset>
        <p className="text-xs text-muted">2 to 24 letters, numbers or dashes, not used by another room. Leave it blank to remove it.</p>
      </form>

      <section className="space-y-2 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold">Personal links</h3>
        <p className="text-sm text-muted">
          Everyone who signs up gets their own link that lets them straight in, without signing up again. It is in their confirmation, and staff with Manage can see each one on the
          room&apos;s Sign-ups tab. Landing pages built elsewhere can sign people up too: ask a developer to connect them.
        </p>
      </section>
    </div>
  );
}
