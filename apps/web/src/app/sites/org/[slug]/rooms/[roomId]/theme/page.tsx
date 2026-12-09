import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, brandShared, brandTheme, brandThemes } from "@/features/rooms/server";
import { ThemeEditor } from "@/features/rooms/theme-editor";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { themeUsage, topBarModeOf, topBarOf } from "../../../../../../../../../../modules/rooms/rooms";

/** A room's Branding tab: edits the theme the room uses (Settings → General → Theme picks another). */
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
    const [own, themes, rooms] = await Promise.all([brandTheme(api, room, ctx.brand.id), brandThemes(api, ctx.brand.id), api.listRooms(ctx.brand.id)]);
    data = { room, ...own, topBar: topBarOf(brandShared(themes).topBar), usedBy: themeUsage(rooms).get(room.themeId) ?? 1, themeCount: themes.length };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, theme, owned, topBar, usedBy, themeCount } = data;
  const roomBar = topBarModeOf(room.topBarMode);
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="rounded-xl border border-line bg-white p-4 text-sm sm:p-5">
        <p>
          This room uses the theme <strong>{theme.name}</strong>.{" "}
          {themeCount > 1 ? (
            <>
              To use another of {ctx.brand.name}&apos;s {themeCount} themes, pick it in{" "}
              <Link href={`/rooms/${room.id}`} className="text-accent hover:underline">
                Settings → General → Theme
              </Link>
              .
            </>
          ) : (
            <>Make more looks in Themes, then pick one in Settings → General → Theme.</>
          )}{" "}
          <Link href="/rooms/themes" className="text-accent hover:underline">
            Manage themes
          </Link>
        </p>
      </div>
      <ThemeEditor
        theme={theme}
        target={{ roomId: room.id }}
        brandName={ctx.brand.name}
        usedBy={usedBy}
        canWrite={access.can.write}
        roomsOrigin={roomsOrigin}
        topBar={topBar}
        topBarNote={roomBar === "brand" ? "This room uses these links." : roomBar === "own" ? "This room uses its own links instead (Settings → Top bar)." : "This room shows no links (Settings → Top bar)."}
        notice={owned ? null : <p className="text-xs text-muted">This theme was made outside PubCommand and may be shared. Saving gives this room its own copy for {ctx.brand.name}.</p>}
      />
    </div>
  );
}
