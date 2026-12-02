import Link from "next/link";
import { TabLink } from "@/components/tab-link";
import { Denied } from "@/components/ui";
import { brainStaff } from "@/features/main-brain/staff";

/** VidRipper in the admin console: the Intel video capture, running in the console workspace. */
export default async function ConsoleIntelLayout({ children }: { children: React.ReactNode }) {
  const staff = await brainStaff();
  if (!staff) return <Denied title="VidRipper needs the platform.brain.manage permission" />;
  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">VidRipper</h1>
          <p className="text-sm text-muted">Capture videos from publications across the industry: a Rev AI transcript (the promo), screenshots and the AI read. Every capture feeds the Master Brain.</p>
        </div>
        <nav className="flex gap-1" aria-label="VidRipper">
          <TabLink href="/intel/videos" className="inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium" activeClassName="bg-[#eef2ff] text-[#1e3a8a]" inactiveClassName="hover:bg-canvas">
            Videos
          </TabLink>
          <Link href="/brain/past?show=videos" className="inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium hover:bg-canvas">
            Past videos (Master Brain)
          </Link>
        </nav>
      </div>
      {children}
    </div>
  );
}
