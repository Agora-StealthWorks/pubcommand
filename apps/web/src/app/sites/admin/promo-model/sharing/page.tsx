import { hasFullPlatformAccess, platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import { Denied, Flash } from "@/components/ui";
import { readPlatformSharing } from "@/features/promo-model/sharing";
import { VISIBILITY_RULE } from "@/features/promo-model/visibility";
import { savePlatformPromoSharing } from "@/features/promo-model/sharing-actions";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Console → Promo Model → Sharing: may organizations see other organizations' promos (those shown to all organizations)? */
export default async function PromoSharingPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const query = await searchParams;
  const enabled = await readPlatformSharing();
  const canEdit = hasFullPlatformAccess(staff.role);
  return (
    <div className="max-w-2xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <form action={savePlatformPromoSharing} className="space-y-3 rounded-xl border border-line bg-white p-5">
        <h2 className="text-base font-semibold">Sharing between organizations</h2>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={enabled} disabled={!canEdit} className="mt-1 h-4 w-4" />
          <span>
            <span className="font-semibold">Organizations can see other organizations&apos; promos</span>
            <span className="mt-0.5 block text-muted">
              Adds &ldquo;Shared by other organizations&rdquo; to every organization&apos;s Promo Directory, with the promos whose visibility is
              &ldquo;All organizations&rdquo;: title, publisher, publication, guru,
              mail date, grades and results tier, and the copy when the owner shares it. Never revenue or other money, and read-only.
              An organization can opt out in its Settings → General.
            </span>
          </span>
        </label>
        <p className="text-xs text-muted">{VISIBILITY_RULE} Change one promo with its Visibility dropdown (Promo Directory or the promo&apos;s page).</p>
        {canEdit ? <Button type="submit">Save</Button> : <p className="text-sm text-muted">Only platform admins can change this.</p>}
      </form>
    </div>
  );
}
