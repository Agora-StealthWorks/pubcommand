import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { TabLink } from "@/components/tab-link";
import { roomsPage } from "@/features/rooms/guard";

export default async function RoomsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const group = [{ href: "/rooms", match: ["/rooms/new"] }, { href: "/rooms/themes" }, { href: "/rooms/streams" }, { href: "/rooms/chat-rules" }, { href: "/rooms/badges" }, { href: "/rooms/bots" }, { href: "/rooms/moderators" }, { href: "/rooms/address" }];
  const tabs = [
    ["/rooms", "Rooms", true],
    ["/rooms/themes", "Themes", true],
    ["/rooms/streams", "Streams", true],
    ["/rooms/chat-rules", "Chat rules", true],
    ["/rooms/badges", "User badges", true],
    ["/rooms/bots", "Bots", access.can.manage],
    ["/rooms/moderators", "Moderators", access.can.manage],
    ["/rooms/address", "Room address", access.can.manage],
  ] as const;
  return (
    <div className="min-w-0">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Live Rooms</h1>
        <p className="text-sm text-muted">{access.ctx.brand.name}&apos;s webinar rooms: live shows, sign-up gates, calls-to-action and private questions.</p>
      </div>
      <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Live Rooms sections">
        {tabs.filter(([, , show]) => show).map(([href, label]) => (
          <TabLink
            key={href}
            href={href}
            group={group}
            className="inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium"
            activeClassName="border-accent text-accent"
            inactiveClassName="border-transparent text-muted hover:text-ink"
          >
            {label}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
