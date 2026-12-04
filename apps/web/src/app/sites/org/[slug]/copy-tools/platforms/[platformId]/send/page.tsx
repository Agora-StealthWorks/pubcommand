import { Button, Label, Textarea, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Flash } from "@/components/ui";
import { sendPlatformAction } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { findPlatform } from "@/features/copy-tools/data";
import { loadPlatformTemplate, mergeValues, platformLink, platformView } from "@/features/copy-tools/send";
import { mergePlatformText, missingForSend, platformFilename } from "../../../../../../../../../../../modules/copy-tools/platform";

export default async function ReviewAndSendPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; platformId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug, platformId } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const platform = await findPlatform(viewer, platformId);
  if (!platform) notFound();
  if (platform.status !== "draft" || platform.authorId !== viewer.userId || !viewer.canWrite) redirect(`/copy-tools/platforms/${platform.id}`);
  const view = await platformView(viewer, platform);
  const missing = missingForSend({ workingTitle: platform.workingTitle, publicationId: platform.publicationId, sections: view.sections, hasProject: Boolean(platform.projectId) });
  const template = await loadPlatformTemplate(viewer.organizationId, viewer.brandId);
  // A new version's number is set when it is sent; show the next one.
  const versionNo = platform.projectId ? null : 1;
  const values = mergeValues(view, { senderName: viewer.name, brandName: viewer.brand.name, platformLink: platformLink(viewer, platform.id), versionNo });

  return (
    <div className="max-w-3xl">
      <p className="text-sm">
        <Link href={`/copy-tools/platforms/${platform.id}`} className="text-accent">
          ← Back to the platform
        </Link>
      </p>
      <h2 className="mt-1 mb-1 text-lg font-semibold">Review and send</h2>
      <p className="mb-4 text-sm text-muted">
        Sending emails the platform to the team{platform.projectId ? " as a new version of its promo project." : " and creates the promo project and its draft promo in the Calendar."} No approval step.
      </p>
      <Flash error={query.error} notice={query.notice} />
      {missing.length ? (
        <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">Fill in before sending: {missing.join(", ")}.</p>
      ) : null}
      <form action={sendPlatformAction} className="space-y-4 rounded-xl border border-line bg-white p-4">
        <input type="hidden" name="platformId" value={platform.id} />
        <div>
          <p className="text-sm font-medium">To</p>
          {template.recipients.length ? (
            <p className="pc-break text-sm text-muted">{template.recipients.join(", ")}</p>
          ) : (
            <p className="text-sm text-muted">No usual recipients are set for {viewer.brand.name} yet{viewer.canSettings ? "" : " (an admin sets them in Email settings)"}.</p>
          )}
          {viewer.canSettings ? (
            <Link href="/copy-tools/settings" className="text-xs text-accent">
              Change the usual recipients
            </Link>
          ) : null}
        </div>
        <div>
          <Label htmlFor="send-extra">Add someone</Label>
          <Input id="send-extra" name="extraRecipients" placeholder="name@example.com, another@example.com" />
        </div>
        <div>
          <Label htmlFor="send-subject">Subject</Label>
          <Input id="send-subject" name="subject" maxLength={300} defaultValue={mergePlatformText(template.subject, values).replace(/\s+/g, " ")} />
        </div>
        <div>
          <Label htmlFor="send-body">Body</Label>
          <Textarea id="send-body" name="body" rows={14} maxLength={8000} defaultValue={mergePlatformText(template.body, values)} />
        </div>
        <p className="text-sm text-muted">📎 The Word document &ldquo;{platformFilename(view.title, versionNo)}&rdquo; (COPY PLATFORM) is attached. It goes out through {viewer.brand.name}&apos;s email set-up (Settings → Email).</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href={`/copy-tools/platforms/${platform.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
            Back
          </Link>
          <Button type="submit" disabled={missing.length > 0}>
            Send
          </Button>
        </div>
      </form>
    </div>
  );
}
