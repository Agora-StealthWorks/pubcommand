import { Denied } from "@/components/ui";
import { MailingsReport } from "@/features/mailings/mailings-view";
import { reportingAccess } from "@/features/reporting/org-access";

export const dynamic = "force-dynamic";

/** Reporting → Mailings: every affiliate's Agora sends in the organization's own market (Financial or Health). */
export default async function OrgReportingMailings({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  return <MailingsReport params={await searchParams} viewerOrgId={access.organizationId} market={access.market} lockMarket={access.market !== "all"} />;
}
