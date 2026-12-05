import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { createIssueAction } from "@/features/calendar/actions";
import { calendarPage } from "@/features/calendar/context";
import { loadFormExtras } from "@/features/calendar/options";
import { listPublications } from "@/features/calendar/data";
import { IssueForm } from "@/features/calendar/issue-form";
import { isDay } from "../../../../../../../../../../modules/editorial/dates";

export default async function NewIssuePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; pub?: string; type?: string; promo?: string; error?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const extras = await loadFormExtras(ctx.resolved.id, ctx.brand);
  if (!ctx.canWrite) return <Denied title="You can view the calendar but not add issues" />;
  const publications = await listPublications(ctx.resolved.id, ctx.brand.id);
  // From a promo project ("+ Add its launch send"): the project is linked and the type starts as Promo Launch.
  const promo = extras.promos.find((p) => p.id === query.promo);
  return (
    <div className="max-w-4xl">
      <h2 className="mb-3 text-xl font-semibold">New issue</h2>
      <Flash error={query.error} />
      <IssueForm
        extras={extras}
        action={createIssueAction}
        publications={publications}
        defaults={{ mailDate: isDay(query.date) ? query.date : undefined, publicationCode: query.pub, issueType: query.type ?? (promo ? "promo_launch" : undefined), promoProjectId: promo?.id }}
      />
    </div>
  );
}
