import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { updateProjectAction } from "@/features/promo-projects/actions";
import { loadProject } from "@/features/promo-projects/data";
import { ProjectForm } from "@/features/promo-projects/project-form";
import { brandGuruOptions, brandPublicationOptions } from "@/features/promo-projects/records";

export default async function EditPromoProjectPage({ params, searchParams }: { params: Promise<{ slug: string; projectId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug, projectId } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  if (!ctx.canWrite) return <Denied />;
  const loaded = await loadProject(ctx.resolved.id, projectId);
  if (!loaded || loaded.project.brandId !== ctx.brand.id) notFound();
  const [publications, gurus] = await Promise.all([brandPublicationOptions(ctx.resolved.id, ctx.brand.id), brandGuruOptions(ctx.resolved.id, ctx.brand.id)]);
  const p = loaded.project;
  return (
    <div className="max-w-4xl space-y-4">
      <Flash error={query.error} />
      <h2 className="text-xl font-semibold">Edit {loaded.promo.title}</h2>
      <ProjectForm
        action={updateProjectAction}
        values={{
          projectId: p.id,
          title: loaded.promo.title,
          publicationId: loaded.promo.publicationRefId,
          guruIds: loaded.gurus.map((g) => g.id),
          format: p.format,
          targetedDate: p.targetedDate,
          launchDate: p.launchDate,
          launchEstimated: p.launchEstimated,
          notes: p.notes,
          hotlistPageUrl: p.hotlistPageUrl,
          promoFileUrl: p.promoFileUrl,
        }}
        publications={publications}
        gurus={gurus}
        submitLabel="Save"
      />
    </div>
  );
}
