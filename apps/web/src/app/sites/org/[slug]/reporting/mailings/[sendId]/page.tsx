import { Denied } from "@/components/ui";
import { MailingSendPage } from "@/features/mailings/send-view";
import { ispyOrgScope } from "@/features/ispy/org-data";
import { reportingAccess } from "@/features/reporting/org-access";

export const dynamic = "force-dynamic";

export default async function OrgReportingMailingSend({ params, searchParams }: { params: Promise<{ slug: string; sendId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug, sendId } = await params;
  const access = await reportingAccess(slug);
  if (!access.ok) return <Denied title={access.error} />;
  return <MailingSendPage id={sendId} market={access.market} viewerOrgId={access.organizationId} query={await searchParams} showIspy={(await ispyOrgScope(slug, undefined)).ok} />;
}
