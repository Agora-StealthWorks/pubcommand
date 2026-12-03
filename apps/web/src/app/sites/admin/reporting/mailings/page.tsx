import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied } from "@/components/ui";
import { MailingsReport } from "@/features/mailings/mailings-view";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Reporting → Mailings (console): every Agora send, every market. */
export default async function ReportingMailingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  return <MailingsReport params={await searchParams} viewerOrgId={null} />;
}
