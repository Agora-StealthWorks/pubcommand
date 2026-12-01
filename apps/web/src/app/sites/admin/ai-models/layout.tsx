import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Denied, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";

/** AI Models: speed, cost and failures of every AI feature, its model, and a test bench. Staff who can manage apps. */
export default async function AiModelsLayout({ children }: { children: React.ReactNode }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) return <Denied />;
  return (
    <div className="min-w-0">
      <PageHeader
        title="AI Models"
        description="How fast, how costly and how reliable each AI feature is, which model it uses, and a test bench to try other models on real requests."
      />
      {children}
    </div>
  );
}
