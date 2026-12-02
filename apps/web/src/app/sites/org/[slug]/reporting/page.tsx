import { Denied } from "@/components/ui";
import { reportingAccess } from "@/features/reporting/org-access";
import { orgReportingBreakdown } from "@/features/reporting/org-actions";
import { SalesReport } from "@/features/reporting/sales-view";

export const dynamic = "force-dynamic";

/** Sales for the organization's own publications (rows whose pub code is one of its registry publications). */
export default async function OrgReportingSales({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  return <SalesReport params={await searchParams} orgId={access.organizationId} breakdown={orgReportingBreakdown} />;
}
