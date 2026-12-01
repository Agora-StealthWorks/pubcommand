import { can } from "@pubcommand/core";
import { Button, Input, Label } from "@pubcommand/ui";
import { tenantDb } from "@pubcommand/db";
import { notFound } from "next/navigation";
import { OrgBrandingForm } from "@/components/org-branding-form";
import { SlugField } from "@/components/slug-field";
import { orgBrandingSummary } from "@/features/org-branding/server";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { getOrgContext } from "@/lib/org";
import { saveOrganizationBranding, updateSettings, updateSlug } from "@/server/org-actions";
import { readPlatformSharing } from "@/features/promo-model/sharing";
import { VISIBILITY_RULE } from "@/features/promo-model/visibility";
import { saveOrgPromoSharing } from "@/features/promo-model/sharing-actions";

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!can(ctx.subject, "settings.manage", ctx.scope)) return <Denied />;
  const hasPromos = ctx.subject.entitledModuleIds.includes("promo-studio");
  const [settings, branding, platformSharing] = await Promise.all([
    tenantDb(ctx.resolved.id).orgSettings.findUnique({ where: { organizationId: ctx.resolved.id } }),
    orgBrandingSummary(ctx.resolved.id),
    hasPromos ? readPlatformSharing() : Promise.resolve(false),
  ]);
  // Keep ?org= on a bare localhost host so the preview reaches this organization.
  const local = ctx.request.host.startsWith("localhost") || ctx.request.host.startsWith("127.");
  const logoSrc = (slot: "light" | "dark") => `/org-logo?slot=${slot}&v=${branding?.version ?? 0}${local ? `&org=${encodeURIComponent(ctx.resolved.slug)}` : ""}`;
  return (
    <div className="max-w-xl min-w-0">
      <PageHeader title="General" description="Workspace name, timezone, organization logo and web address." />
      <Flash error={query.error} notice={query.notice} />
      <form action={updateSettings} className="space-y-3 rounded-lg border border-line bg-white p-5">
        <Label htmlFor="displayName">Display name</Label>
        <Input id="displayName" name="displayName" defaultValue={settings?.displayName ?? ctx.resolved.name} />
        <Label htmlFor="timezone">Timezone</Label>
        <Input id="timezone" name="timezone" defaultValue={settings?.timezone ?? "America/New_York"} />
        <Label htmlFor="supportEmail">Support email</Label>
        <Input id="supportEmail" name="supportEmail" defaultValue={settings?.supportEmail ?? ""} />
        <Button type="submit" className="w-full sm:w-auto">Save settings</Button>
      </form>
      <section id="branding" className="mt-6 rounded-lg border border-line bg-white p-5">
        <h2 className="text-base font-semibold">Organization logo</h2>
        <p className="mb-3 mt-1 text-sm text-muted">
          {ctx.resolved.name}&apos;s own logo, separate from your brands&apos; logos (those are in Settings → Brands). It shows on the PubCommand home page and on your sign-in page.
        </p>
        <OrgBrandingForm
          action={saveOrganizationBranding}
          hidden={{}}
          name={ctx.resolved.name}
          logoLight={branding?.hasLight ? logoSrc("light") : null}
          logoDark={branding?.hasDark ? logoSrc("dark") : null}
          primaryColor={branding?.primaryColor ?? null}
          canEdit
        />
      </section>
      {hasPromos ? (
        <form id="promo-sharing" action={saveOrgPromoSharing} className="mt-6 space-y-3 rounded-lg border border-line bg-white p-5">
          <h2 className="text-base font-semibold">Promo sharing</h2>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" name="shareSentPromos" defaultChecked={settings?.shareSentPromos ?? true} className="mt-1 h-4 w-4" />
            <span>
              <span className="font-semibold">Share our promos with other organizations</span>
              <span className="mt-0.5 block text-muted">
                Other organizations see your promos that are shown to all organizations (title, publisher, publication, guru, mail date,
                grades and results tier), read-only. Never your revenue or other money. {VISIBILITY_RULE}
              </span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" name="shareSentPromoCopy" defaultChecked={settings?.shareSentPromoCopy ?? true} className="mt-1 h-4 w-4" />
            <span>
              <span className="font-semibold">Include the copy</span>
              <span className="mt-0.5 block text-muted">They can also read the copy of those promos (its versions, breakdown and copy factors).</span>
            </span>
          </label>
          {platformSharing ? null : <p className="text-xs text-muted">PubCommand has sharing between organizations turned off right now, so nothing is shared.</p>}
          <Button type="submit" className="w-full sm:w-auto">Save promo sharing</Button>
        </form>
      ) : null}
      <form action={updateSlug} className="mt-6 space-y-3 rounded-lg border border-line bg-white p-5">
        <SlugField current={ctx.resolved.slug} />
        <Button type="submit" variant="secondary" className="w-full sm:w-auto">Change web address</Button>
      </form>
    </div>
  );
}
