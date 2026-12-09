import { Button, Input, Label } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { createRoomAction } from "@/features/rooms/actions";
import type { RemoteStream } from "@/features/rooms/client";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage } from "@/features/rooms/server";
import { ApiProblem, BackToRooms, NotConnected } from "@/features/rooms/ui";
import { MODE_HELP, MODE_LABELS, ROOM_MODES, roomUrl } from "../../../../../../../../../modules/rooms/rooms";

export default async function NewRoomPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.write");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  let streams: RemoteStream[] = [];
  let problem: string | null = null;
  try {
    streams = await access.api.listStreams(access.ctx.brand.id);
  } catch (error) {
    problem = apiErrorMessage(error);
  }
  const roomsOrigin = await brandRoomsOrigin(access.api, access.ctx.brand.id);
  return (
    <div className="space-y-4">
      <BackToRooms />
      <Flash error={query.error} />
      {problem ? <ApiProblem message={problem} /> : null}
      <form action={createRoomAction} className="max-w-2xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">New room</h2>
        <div className="space-y-1.5">
          <Label htmlFor="r-title">Title</Label>
          <Input id="r-title" name="title" required maxLength={200} placeholder="2027 Market Outlook" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r-slug">Link name</Label>
          <Input id="r-slug" name="slug" maxLength={80} placeholder="outlook-2027" pattern="[a-z0-9\-]{2,80}" />
          <p className="text-xs text-muted">The end of the room&apos;s link: {roomUrl(roomsOrigin, "link-name")}. Leave empty to use the title.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r-mode">Mode</Label>
          <select id="r-mode" name="mode" className="pc-control w-full" defaultValue="LIVE_CHAT">
            {ROOM_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {MODE_LABELS[mode]}: {MODE_HELP[mode]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="r-stream">Stream</Label>
          <select id="r-stream" name="streamId" className="pc-control w-full" defaultValue={streams[0]?.id ?? ""}>
            <option value="">No stream yet</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted">Only {access.ctx.brand.name}&apos;s streams. Add one under Streams.</p>
        </div>
        <p className="text-xs text-muted">The room starts in {access.ctx.brand.name}&apos;s branding with a free sign-up gate. You can change both after.</p>
        <Button type="submit">Create room</Button>
      </form>
    </div>
  );
}
