import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { createProjectAction } from "@/features/promo-projects/actions";
import { brandStages, projectMembers } from "@/features/promo-projects/data";
import { ProjectForm } from "@/features/promo-projects/project-form";
import { brandGuruOptions, brandPublicationOptions } from "@/features/promo-projects/records";

/** "+ Promo project": a project without a copy platform, e.g. an idea for the backlog. Its promo starts as a draft. */
export default async function NewPromoProjectPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  if (!ctx.canWrite) return <Denied />;
  const [stages, publications, gurus, members] = await Promise.all([
    brandStages(ctx.resolved.id, ctx.brand.id),
    brandPublicationOptions(ctx.resolved.id, ctx.brand.id),
    brandGuruOptions(ctx.resolved.id, ctx.brand.id),
    projectMembers(ctx.resolved.id),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <Flash error={query.error} />
      <div>
        <h2 className="text-xl font-semibold">New promo project</h2>
        <p className="text-sm text-muted">
          For {ctx.brand.name}. Pick Idea to keep it in the Idea backlog. A promo that starts from a copy platform gets its project when the platform is sent from Copy tools.
        </p>
      </div>
      <ProjectForm action={createProjectAction} values={null} publications={publications} gurus={gurus} stages={stages} members={members} submitLabel="Add promo project" />
    </div>
  );
}
