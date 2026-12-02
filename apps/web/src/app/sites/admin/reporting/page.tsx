import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { SalesReport } from "@/features/reporting/sales-view";
import { reportingBreakdown } from "@/server/reporting-actions";

export const dynamic = "force-dynamic";

export default async function ReportingSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Checked here too: a layout's check does not cover a page rendered on its own.
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  return <SalesReport params={await searchParams} viewerOrgId={null} breakdown={reportingBreakdown} />;
}
