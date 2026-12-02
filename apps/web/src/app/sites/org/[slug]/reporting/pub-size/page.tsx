import { Denied } from "@/components/ui";
import { reportingAccess } from "@/features/reporting/org-access";
import { PubSizeReport } from "@/features/reporting/pub-size-view";

export const dynamic = "force-dynamic";

/** List sizes and growth of the organization's own publications. */
export default async function OrgReportingPubSize({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ sort?: string; dir?: string }> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  return <PubSizeReport query={await searchParams} orgId={access.organizationId} basePath="/reporting/pub-size" />;
}
