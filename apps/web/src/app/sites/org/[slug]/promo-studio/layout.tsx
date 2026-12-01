import { can } from "@pubcommand/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * The Promo Analyzer's frame: access checks only. The promo list lives on the landing page (the Promo Directory),
 * so the other views (Copy lab, Performance, Lessons…) render full width. A promo profile gets a link back to it.
 */
export default async function PromoAnalyzerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!ctx.subject.entitledModuleIds.includes("promo-studio")) return <Denied title="Promo Analyzer is turned off" />;
  if (!can(ctx.subject, "promo.read", ctx.scope)) return <Denied />;
  if (!ctx.brand) return <Denied title="Add a brand in Settings → Brands first" />;
  const request = await currentRequest();
  const segments = request.pathname.split("/");
  const market = segments[2] === "market" && UUID.test(segments[3] ?? "");
  const profile = market || UUID.test(segments[2] ?? "");

  return (
    <div className="min-w-0">
      {profile ? (
        <Link href={market ? "/promo-studio?scope=market" : "/promo-studio"} className="mb-3 inline-flex min-h-9 items-center text-sm font-semibold text-accent hover:underline">
          ← Promo Directory{market ? " · Market" : ""}
        </Link>
      ) : null}
      {children}
    </div>
  );
}
