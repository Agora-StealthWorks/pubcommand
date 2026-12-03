import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied } from "@/components/ui";
import { MailingSendPage } from "@/features/mailings/send-view";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ReportingMailingSend({ params, searchParams }: { params: Promise<{ sendId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const { sendId } = await params;
  return <MailingSendPage id={sendId} market="all" viewerOrgId={null} query={await searchParams} />;
}
