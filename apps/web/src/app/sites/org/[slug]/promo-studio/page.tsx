import { hasFullPlatformAccess } from "@pubcommand/core";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { listDirectory, parseDirectoryParams } from "@/features/promo-model/directory";
import { readPlatformSharing } from "@/features/promo-model/sharing";
import { PromoDirectory } from "@/features/promo-model/ui/directory-view";
import { promoPage } from "@/features/promos/guard";
import { readStaff } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * The Promo Analyzer's landing page: the Promo Directory. Organizations: Our promos (every brand), Sent by other
 * organizations (when sharing is on) and Market. The admin console (its workspace) re-exports this page and shows the
 * complete collection: every promo of every organization and brand, plus the market library.
 */
export default async function PromoDirectoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const raw = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) {
    if (access.denied === "notfound") notFound();
    return <Denied title={access.denied} />;
  }
  const { ctx, writable } = access;
  const inConsole = ctx.resolved.slug === CONSOLE_ORG_SLUG;
  const query = parseDirectoryParams(raw);
  // A member limited to one brand sees only that brand's promos in Our promos.
  const limitedTo = "membershipBrandId" in ctx.subject && ctx.subject.membershipBrandId ? [ctx.subject.membershipBrandId] : null;
  const [result, sharingOn, staff] = await Promise.all([
    listDirectory({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, brandIds: limitedTo, console: inConsole, ...query }),
    inConsole ? Promise.resolve(false) : readPlatformSharing(),
    inConsole ? readStaff(ctx.auth.user.id) : Promise.resolve(null),
  ]);
  const flash = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : undefined);

  return (
    <PromoDirectory
      query={query}
      result={result}
      brandName={ctx.resolved.name}
      writable={writable}
      console={inConsole}
      sharingOn={sharingOn}
      // Platform admins set each promo's visibility in the console.
      visibilityEditable={inConsole && hasFullPlatformAccess(staff?.role)}
      error={flash("error")}
      notice={flash("notice")}
    />
  );
}
