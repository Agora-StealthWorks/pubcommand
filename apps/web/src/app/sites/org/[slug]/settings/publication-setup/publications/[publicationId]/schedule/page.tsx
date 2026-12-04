import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { savePublicationScheduleAction } from "@/features/pubsetup/actions";
import { pubsetupPage } from "@/features/pubsetup/guard";
import { getEditors, getPublication } from "@/features/pubsetup/read";
import { ScheduleEditor } from "@/features/pubsetup/schedule-editor";

export default async function PublicationSchedulePage({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, publicationId } = await params;
  const query = await searchParams;
  const access = await pubsetupPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx } = access;
  const [pub, editors] = await Promise.all([getPublication(ctx.resolved.id, ctx.brand.id, publicationId), getEditors(ctx.resolved.id, ctx.brand.id)]);
  if (!pub || pub.id !== publicationId || pub.archived) notFound();
  // The publication's own editors first, then the rest of the brand's.
  const own = new Set(pub.editors.map((e) => e.id));
  const writers = [...editors.filter((e) => own.has(e.id)), ...editors.filter((e) => !own.has(e.id))].map((e) => ({ id: e.id, name: e.name }));

  return (
    <div>
      <Link href={`/settings/publication-setup/publications/${pub.id}`} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">
        ← {pub.name}
      </Link>
      <h2 className="mb-1 text-lg font-semibold">Publishing schedule · {pub.name}</h2>
      <p className="mb-4 text-sm text-muted">How often {pub.name} sends. The Calendar&apos;s Planner uses it to show the issues that still need to be planned.</p>
      <Flash error={query.error} notice={query.notice} />
      <ScheduleEditor
        action={savePublicationScheduleAction}
        publicationId={pub.id}
        name={pub.name}
        initial={pub.publishingSchedule}
        writerId={pub.scheduleWriterId}
        writers={writers}
        legacyFrequency={pub.publishingSchedule ? null : pub.frequency}
      />
    </div>
  );
}
