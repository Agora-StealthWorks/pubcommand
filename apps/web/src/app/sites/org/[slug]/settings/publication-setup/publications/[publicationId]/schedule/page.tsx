import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { savePublicationScheduleAction } from "@/features/pubsetup/actions";
import { pubsetupPage } from "@/features/pubsetup/guard";
import { getEditors, getPublication } from "@/features/pubsetup/read";
import { ScheduleCategoryEditors } from "@/features/pubsetup/schedule-categories";
import { parseItemCategory } from "../../../../../../../../../../../../modules/editorial/categories";

export default async function PublicationSchedulePage({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<{ error?: string; notice?: string; category?: string }> }) {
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
      <p className="mb-4 text-sm text-muted">
        How often {pub.name} sends issues, updates and livestreams. Each has its own schedule, and each is optional. Their slots go on the Calendar, and the Editorial Calendar shows what still needs to be planned.
      </p>
      <Flash error={query.error} notice={query.notice} />
      <ScheduleCategoryEditors
        action={savePublicationScheduleAction}
        publicationId={pub.id}
        name={pub.name}
        schedules={pub.schedules}
        writerId={pub.scheduleWriterId}
        writers={writers}
        legacyFrequency={pub.schedules.issue ? null : pub.frequency}
        open={parseItemCategory(query.category)}
      />
    </div>
  );
}
