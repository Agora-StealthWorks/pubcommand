import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { trackAccess } from "@/features/trackrecord/context";
import { TrackHeader } from "@/features/trackrecord/tabs";
import { getOrgContext } from "@/lib/org";

export default async function TrackRecordLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  return (
    <div className="min-w-0">
      <TrackHeader brandName={access.scope.brandName} canWrite={access.scope.canWrite} />
      {children}
    </div>
  );
}
