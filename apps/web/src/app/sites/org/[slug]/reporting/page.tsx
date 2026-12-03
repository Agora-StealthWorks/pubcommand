import { Denied } from "@/components/ui";
import { reportingAccess } from "@/features/reporting/org-access";
import { orgReportingBreakdown } from "@/features/reporting/org-actions";
import { SalesReport } from "@/features/reporting/sales-view";

export const dynamic = "force-dynamic";

/** Sales: every organization's sales, like the console, opening on the brand's market (Financial or Health). */
export default async function OrgReportingSales({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  return <SalesReport params={await searchParams} viewerOrgId={access.organizationId} defaultMarket={access.market} breakdown={orgReportingBreakdown} />;
}
