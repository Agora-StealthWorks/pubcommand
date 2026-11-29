import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { intelAccess } from "@/features/intel/context";
import { getOrgContext } from "@/lib/org";

/**
 * VidRipper, the organization app (/vidripper): capture publication videos into this brand's
 * private captures (Rev AI transcript, screenshots, AI read, Send to Promo Analyzer). The pages
 * are iSpy's video pages (app/sites/org/[slug]/intel/videos); they open with VidRipper or iSpy on.
 */
export default async function VidRipperLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok) return <Denied title={access.error} />;
  return (
    <div className="min-w-0">
      <div className="mb-4 min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">VidRipper</h1>
        <p className="text-sm text-muted">
          Capture promo videos, webinars and sales pages for {access.scope.brand.name}: a transcript (the promo), screenshots and the AI read. Captures stay private to this brand.
        </p>
      </div>
      {children}
    </div>
  );
}
