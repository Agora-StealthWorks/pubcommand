import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { resetEmailTemplate, saveEmailSettings } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { loadPlatformTemplate } from "@/features/copy-tools/send";
import { PLATFORM_MERGE_FIELDS } from "../../../../../../../../../modules/copy-tools/platform";

export default async function CopyEmailSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  if (!viewer.canSettings) return <Denied title="Only an admin can change the copy platform email" />;
  const template = await loadPlatformTemplate(viewer.organizationId, viewer.brandId);

  return (
    <div className="max-w-3xl">
      <h2 className="text-lg font-semibold">Copy platform email</h2>
      <p className="mb-4 text-sm text-muted">
        Who gets a copy platform when someone sends one for {viewer.brand.name}, and what the email says. Each brand has its own. Emails go out through your organization&apos;s email set-up (Settings → Email).
      </p>
      <Flash error={query.error} notice={query.notice} />
      <form action={saveEmailSettings} className="space-y-4 rounded-xl border border-line bg-white p-4">
        <div>
          <Label htmlFor="es-recipients">Usual recipients</Label>
          <Textarea id="es-recipients" name="recipients" rows={3} defaultValue={template.recipients.join("\n")} placeholder="One email address per line" />
          <p className="mt-1 text-xs text-muted">The person sending can add more people each time.</p>
        </div>
        <div>
          <Label htmlFor="es-subject">Subject</Label>
          <Input id="es-subject" name="subject" maxLength={300} defaultValue={template.subject} />
        </div>
        <div>
          <Label htmlFor="es-body">Body</Label>
          <Textarea id="es-body" name="body" rows={14} maxLength={8000} defaultValue={template.body} />
        </div>
        <div className="text-xs text-muted">
          <p className="mb-1 font-medium">Merge fields</p>
          <ul className="grid gap-1 sm:grid-cols-2">
            {PLATFORM_MERGE_FIELDS.map((f) => (
              <li key={f.token}>
                <code>{`{{${f.token}}}`}</code> {f.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex justify-end">
          <Button type="submit">Save</Button>
        </div>
      </form>
      {template.saved ? (
        <form action={resetEmailTemplate} className="mt-3">
          <Button type="submit" variant="ghost" size="sm">
            Back to the default wording
          </Button>
        </form>
      ) : null}
    </div>
  );
}
