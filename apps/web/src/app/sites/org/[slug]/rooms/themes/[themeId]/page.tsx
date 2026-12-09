import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandShared, brandThemes, ownedTheme } from "@/features/rooms/server";
import { ThemeEditor } from "@/features/rooms/theme-editor";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { themeUsage, topBarOf } from "../../../../../../../../../../modules/rooms/rooms";

/** Live Rooms → Themes → a theme: the editor, with every room that uses it. */
export default async function RoomThemeEditPage({ params, searchParams }: { params: Promise<{ slug: string; themeId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, themeId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(themeId)) notFound();
  const { ctx, api } = access;
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let data;
  try {
    const [theme, themes, rooms] = await Promise.all([ownedTheme(api, themeId, ctx.brand.id), brandThemes(api, ctx.brand.id), api.listRooms(ctx.brand.id)]);
    data = { theme, topBar: topBarOf(brandShared(themes).topBar), users: rooms.filter((r) => r.themeId === themeId), usedBy: themeUsage(rooms).get(themeId) ?? 0 };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { theme, topBar, users, usedBy } = data;
  return (
    <div className="space-y-4">
      <Link href="/rooms/themes" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">
        ← All themes
      </Link>
      <Flash error={query.error} notice={query.notice} />
      <ThemeEditor
        theme={theme}
        target={{ themeId: theme.id }}
        brandName={ctx.brand.name}
        usedBy={usedBy}
        canWrite={access.can.write}
        roomsOrigin={roomsOrigin}
        topBar={topBar}
        notice={
          users.length ? (
            <p className="text-xs text-muted">
              Rooms:{" "}
              {users.map((r, i) => (
                <span key={r.id}>
                  {i ? ", " : ""}
                  <Link href={`/rooms/${r.id}`} className="text-accent hover:underline">
                    {r.title}
                  </Link>
                </span>
              ))}
            </p>
          ) : (
            <p className="text-xs text-muted">Pick this theme for a room in its Settings → General → Theme.</p>
          )
        }
      />
    </div>
  );
}
