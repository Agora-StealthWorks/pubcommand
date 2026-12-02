import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { PubSizeReport } from "@/features/reporting/pub-size-view";

export const dynamic = "force-dynamic";

export default async function PublicationSizePage({ searchParams }: { searchParams: Promise<{ sort?: string; dir?: string }> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  return <PubSizeReport query={await searchParams} orgId={null} basePath="/reporting/publications" />;
}
