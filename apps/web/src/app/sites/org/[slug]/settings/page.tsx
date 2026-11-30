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
  const [settings, branding] = await Promise.all([
    tenantDb(ctx.resolved.id).orgSettings.findUnique({ where: { organizationId: ctx.resolved.id } }),
    orgBrandingSummary(ctx.resolved.id),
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
      <form action={updateSlug} className="mt-6 space-y-3 rounded-lg border border-line bg-white p-5">
        <SlugField current={ctx.resolved.slug} />
        <Button type="submit" variant="secondary" className="w-full sm:w-auto">Change web address</Button>
      </form>
    </div>
  );
}
