import Link from "next/link";
import { Denied, PageHeader } from "@/components/ui";
import { isAdminNavGroup, visibleAdminNav } from "@/features/navigation/admin-nav";
import { readSession, readStaff } from "@/lib/auth";

export const metadata = { title: "Platform Settings" };

/** Admin → Platform Settings: a landing page linking to each settings page this person may open. */
export default async function PlatformSettingsPage() {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff) return <Denied title="Platform staff only" />;
  const group = visibleAdminNav(staff.role).find((entry) => isAdminNavGroup(entry) && entry.id === "platform");
  const pages = group && isAdminNavGroup(group) ? group.children.filter((child) => child.href !== "/platform") : [];
  return (
    <div>
      <PageHeader title="Platform Settings" description="Settings that apply to all of PubCommand, not to one organization." />
      {pages.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-sm text-muted">Your staff role has no platform settings to change.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {pages.map((page) => (
            <li key={page.href}>
              <Link href={page.href} className="block min-h-11 rounded-lg border border-line bg-white p-4 hover:border-accent">
                <span className="block font-semibold text-ink">{page.label}</span>
                {page.description ? <span className="mt-1 block text-sm text-muted">{page.description}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
