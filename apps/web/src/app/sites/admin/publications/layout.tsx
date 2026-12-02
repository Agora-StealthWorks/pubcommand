import Link from "next/link";
import { TabLink } from "@/components/tab-link";
import { Denied } from "@/components/ui";
import { ispyStaff } from "@/features/ispy/console-auth";
import { ispyDb } from "@/features/ispy/db";

const TABS = [
  { href: "/publications", label: "Publishers" },
  { href: "/publications/brands", label: "Brands" },
  { href: "/publications/publications", label: "Publications" },
  { href: "/publications/gurus", label: "Gurus" },
  { href: "/publications/unlinked", label: "Unlinked promo fields" },
  { href: "/publications/manage", label: "Manage" },
];

/**
 * Admin → Publications: the one registry of publishers, brands, publications, lists and gurus (AGENTS.md "One record
 * per real thing"). Every app (iSpy, the Promo Analyzer, Reporting…) links to these records by id; this is the one
 * place admins edit them. Every page and action re-checks platform.ispy.manage.
 */
export default async function PublicationsLayout({ children }: { children: React.ReactNode }) {
  const staff = await ispyStaff();
  if (!staff) return <Denied title="Publications needs the platform.ispy.manage permission" />;
  const open = await ispyDb((tx) => tx.registryLinkReview.count({ where: { status: "open" } }));
  return (
    <div className="min-w-0">
      <div className="mb-3">
        <h1 className="text-2xl font-semibold tracking-tight">Publications</h1>
        <p className="text-sm text-muted">One record per publisher, brand, publication and guru. Every app reads names, pub codes and publication types from here: edit them once, here. Every change is audited. <Link href="/publication-types" className="text-accent hover:underline">Publication types</Link> (Front-end, Back-end, Pro…) are listed in Admin Settings.</p>
      </div>
      <nav aria-label="Publications" className="mb-5 flex gap-1 overflow-x-auto rounded-lg border border-line bg-white p-1">
        {TABS.map((t) => (
          // Publishers is /publications and /publications/publishers/…: the longest matching tab wins.
          <TabLink
            key={t.href}
            href={t.href}
            group={TABS}
            className="group inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-semibold"
            activeClassName="bg-accent text-white"
            inactiveClassName="text-ink hover:bg-canvas"
          >
            {t.label}
            {t.href === "/publications/unlinked" && open ? (
              <span className="rounded-full bg-[#fff1c2] px-1.5 text-xs text-[#6b4700] group-aria-[current=page]:bg-white/20 group-aria-[current=page]:text-inherit">{open}</span>
            ) : null}
          </TabLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
