import { notFound } from "next/navigation";
import { TabLink } from "@/components/tab-link";
import { roomsPage } from "@/features/rooms/guard";
import { BackToRooms } from "@/features/rooms/ui";

/** The room's own tabs. Each page loads and checks the room itself (a layout check protects nothing). */
export default async function RoomLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string; roomId: string }> }) {
  const { slug, roomId } = await params;
  const access = await roomsPage(slug);
  if (access.kind !== "ok") return children;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(roomId)) notFound();
  const tabs = [
    [`/rooms/${roomId}`, "Settings", true],
    [`/rooms/${roomId}/entry`, "Entry", true],
    [`/rooms/${roomId}/live`, "Live controls", access.can.live],
    [`/rooms/${roomId}/ctas`, "Calls-to-action", true],
    [`/rooms/${roomId}/chat`, "Chat", true],
    [`/rooms/${roomId}/theme`, "Branding", true],
    [`/rooms/${roomId}/links`, "Links", true],
    [`/rooms/${roomId}/stats`, "Stats", access.can.manage],
    [`/rooms/${roomId}/signups`, "Sign-ups", access.can.manage],
  ] as const;
  const shown = tabs.filter(([, , show]) => show);
  const group = shown.map(([href]) => ({ href }));
  return (
    <div className="space-y-4">
      <BackToRooms />
      <nav className="-mx-1 flex gap-1 overflow-x-auto" aria-label="Room sections">
        {shown.map(([href, label]) => (
          <TabLink
            key={href}
            href={href}
            group={group}
            exact
            className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium"
            activeClassName="bg-accent text-white"
            inactiveClassName="text-muted hover:bg-canvas hover:text-ink"
          >
            {label}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
