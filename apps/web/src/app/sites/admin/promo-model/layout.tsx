import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import Link from "next/link";
import { TabLink } from "@/components/tab-link";
import { Denied, PageHeader } from "@/components/ui";
import { startPromoModelBackfill, updatePromoModelBrainNotes } from "@/features/promo-model/brain-actions";
import { readSession, readStaff } from "@/lib/auth";

/** Promo model: Tracking (how the model works and the monthly report, live), Rules (what held up), Duplicates (possible duplicates to review), Playground (try other reader models) and Sharing (organizations seeing each other's promos shown to all organizations). Staff who can see Reporting. */
export default async function PromoModelLayout({ children }: { children: React.ReactNode }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const canWriteBrain = platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain);
  const canRunJobs = platformCan(staff.role, PLATFORM_PERMISSIONS.manageJobs);
  const tabs = [
    { href: "/promo-model", label: "Tracking" },
    { href: "/promo-model/rules", label: "Rules" },
    { href: "/promo-model/duplicates", label: "Duplicates" },
    { href: "/promo-model/playground", label: "Playground" },
    { href: "/promo-model/sharing", label: "Sharing" },
  ];
  return (
    <div className="min-w-0">
      <PageHeader
        title="Promo Model"
        description="How well the promo model's predictions, frozen before mailing, match each promo's 30-day same-list result. Ranks only, never revenue."
        actions={
          canWriteBrain || canRunJobs ? (
            <div className="flex flex-wrap gap-2">
              {canRunJobs ? (
                <form action={startPromoModelBackfill}>
                  <button
                    type="submit"
                    title="Adds promo codes, versions, buckets, mail months and the training readings from data that already exists. Safe to run again."
                    className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-medium hover:bg-canvas"
                  >
                    Fill promo record
                  </button>
                </form>
              ) : null}
              {canWriteBrain ? (
                <form action={updatePromoModelBrainNotes}>
                  <button type="submit" className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-medium hover:bg-canvas">
                    Update Brain notes
                  </button>
                </form>
              ) : null}
            </div>
          ) : null
        }
      />
      <nav className="mb-5 flex flex-wrap items-center gap-1 border-b border-line pb-2" aria-label="Promo model">
        {tabs.map((tab) => (
          <TabLink
            key={tab.href}
            href={tab.href}
            group={tabs}
            className="inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium"
            activeClassName="bg-[#eef2ff] text-[#1e3a8a]"
            inactiveClassName="text-ink hover:bg-canvas"
          >
            {tab.label}
          </TabLink>
        ))}
        <Link href={`/brain?folder=${encodeURIComponent("Promo model")}`} className="ml-auto inline-flex min-h-9 items-center px-3 text-sm font-medium text-accent">
          Brain notes →
        </Link>
      </nav>
      {children}
    </div>
  );
}
