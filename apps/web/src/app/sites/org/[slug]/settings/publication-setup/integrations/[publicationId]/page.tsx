import { tenantDb } from "@pubcommand/db";
import { Badge, Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { savePublicationSms } from "@/features/pubsetup/integration-actions";
import { UUID, pubsetupPage } from "@/features/pubsetup/guard";
import { PubChip } from "@/features/pubsetup/ui";
import { SMS_SIGNUP_DEFAULT_API, SMS_SIGNUP_DEFAULT_SYSTEM, publicationSmsProblems } from "../../../../../../../../../../../modules/funnels/sms";

function Field({ label, name, hint, defaultValue, placeholder, type = "text", mono }: { label: string; name: string; hint?: string; defaultValue: string | null; placeholder?: string; type?: string; mono?: boolean }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <Input id={name} name={name} type={type} defaultValue={defaultValue ?? ""} placeholder={placeholder} className={mono ? "font-mono" : undefined} />
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** One publication's integrations. Today: SMS signup (Oxford Group SMS API → Iterable). */
export default async function PublicationIntegrationsPage({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, publicationId } = await params;
  const query = await searchParams;
  const access = await pubsetupPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx } = access;
  if (!UUID.test(publicationId)) notFound();
  const db = tenantDb(ctx.resolved.id);
  const pub = await db.calendarPublication.findFirst({
    where: { id: publicationId, brandId: ctx.brand.id, deletedAt: null },
    select: { id: true, code: true, name: true, color: true, smsEnabled: true, smsApiUrl: true, smsSystem: true, smsListCodes: true, smsSourceCode: true, smsCampaignName: true, smsCompanyName: true, smsProgramName: true, smsPrivacyUrl: true, smsTermsUrl: true },
  });
  if (!pub) notFound();
  const [forms, failed] = await Promise.all([
    db.funnelSmsForm.findMany({ where: { publicationId: pub.id }, select: { id: true, name: true, funnel: { select: { id: true, name: true, deletedAt: true } } }, orderBy: { createdAt: "asc" } }),
    db.funnelSmsOptin.count({ where: { form: { publicationId: pub.id }, deliveryStatus: "failed" } }),
  ]);
  const problems = publicationSmsProblems(pub);
  const fresh = !pub.smsApiUrl && !pub.smsSystem;

  return (
    <div className="space-y-5">
      <Link href="/settings/publication-setup/integrations" className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">
        ← Integrations
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Integrations · {pub.name}</h2>
        <PubChip code={pub.code} color={pub.color} />
      </div>
      <Flash error={query.error} notice={query.notice} />

      <form action={savePublicationSms} className="space-y-5 rounded-xl border border-line bg-white p-4">
        <input type="hidden" name="publicationId" value={pub.id} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">SMS signup</h3>
            <p className="text-sm text-muted">Funnel SMS forms that pick {pub.name} send every new sign-up here, with the exact consent text the visitor saw. This account belongs to this publication only.</p>
          </div>
          {pub.smsEnabled && !problems.length ? <Badge tone="ok">Connected</Badge> : pub.smsEnabled ? <Badge tone="warn">Incomplete</Badge> : <Badge>Not connected</Badge>}
        </div>

        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="smsEnabled" defaultChecked={pub.smsEnabled} className="h-4 w-4" />
          Send sign-ups to this publication&apos;s SMS system
        </label>

        <fieldset className="space-y-4 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">Account</legend>
          <Field label="SMS signup API address" name="smsApiUrl" type="url" mono defaultValue={fresh ? SMS_SIGNUP_DEFAULT_API : pub.smsApiUrl} hint="The Oxford Group SMS signup endpoint (the same one the WordPress plugin and PLF use). Change it only if you were given a different one." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="System" name="smsSystem" mono defaultValue={fresh ? SMS_SIGNUP_DEFAULT_SYSTEM : pub.smsSystem} hint="Which texting platform the API files the sign-up in, e.g. iterablev2." />
            <Field label="Default list code(s)" name="smsListCodes" mono defaultValue={pub.smsListCodes} placeholder="e.g. FMSMS" hint="The publication's SMS list. Several: comma-separated. A form can use its own." />
            <Field label="Default source code" name="smsSourceCode" mono defaultValue={pub.smsSourceCode} placeholder="e.g. X3266B00" hint="Used when the form and page address give none." />
            <Field label="Default campaign name" name="smsCampaignName" mono defaultValue={pub.smsCampaignName} placeholder="e.g. SAT_LAUNCH" hint="Iterable journeys key off this. A form can use its own." />
          </div>
        </fieldset>

        <fieldset className="space-y-4 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">Consent defaults</legend>
          <p className="text-sm text-muted">New and blank SMS forms that pick this publication take these for their consent wording.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Texts come from (company)" name="smsCompanyName" defaultValue={pub.smsCompanyName} placeholder="e.g. The Oxford Club" />
            <Field label="Program name" name="smsProgramName" defaultValue={pub.smsProgramName} placeholder="e.g. Matt McCall SMS program" />
            <Field label="Privacy policy link" name="smsPrivacyUrl" type="url" defaultValue={pub.smsPrivacyUrl} placeholder="https://" />
            <Field label="SMS terms link" name="smsTermsUrl" type="url" defaultValue={pub.smsTermsUrl} placeholder="https://" />
          </div>
        </fieldset>

        {problems.length ? (
          <ul className="space-y-1 text-sm text-[#93370d]">
            {problems.map((problem) => (
              <li key={problem}>! {problem}</li>
            ))}
          </ul>
        ) : null}
        <Button type="submit">Save SMS signup</Button>
      </form>

      <section className="space-y-2 rounded-xl border border-line bg-white p-4">
        <h3 className="font-semibold">SMS forms using {pub.code}</h3>
        {failed ? <p className="text-sm text-[#b42318]">{failed} sign-up{failed === 1 ? "" : "s"} did not reach the SMS system. Open the funnel&apos;s SMS forms tab to send them again.</p> : null}
        {forms.length ? (
          <ul className="space-y-1 text-sm">
            {forms
              .filter((form) => !form.funnel.deletedAt)
              .map((form) => (
                <li key={form.id}>
                  <Link href={`/funnels/${form.funnel.id}?tab=sms&form=${form.id}#sms-${form.id}`} className="text-accent hover:underline">
                    {form.funnel.name} · {form.name}
                  </Link>
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No funnel SMS form picks this publication yet. In a funnel, open SMS forms and choose {pub.code} under “Send sign-ups to”.</p>
        )}
      </section>
    </div>
  );
}
