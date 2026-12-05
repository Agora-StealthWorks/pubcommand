import { tenantDb } from "@pubcommand/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, PageHeader } from "@/components/ui";
import { aggregatorContext } from "@/features/aggregator/context";
import { FeedWizard } from "@/features/aggregator/wizard-form";
import { isEngine, type Engine } from "../../../../../../../../../modules/aggregator/feed";

export default async function NewFeedPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ topic?: string; researchProjectId?: string; error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  if (!viewer.canWrite) {
    return (
      <div>
        <PageHeader title="New feed" />
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">You need aggregator.write to make a feed. Ask an admin.</p>
      </div>
    );
  }
  const settings = await tenantDb(viewer.organizationId).aggregatorSettings.findFirst({ where: { organizationId: viewer.organizationId }, select: { defaultEngine: true } });
  const engine: Engine = settings && isEngine(settings.defaultEngine) ? (settings.defaultEngine as Engine) : "PUBCOMMAND";
  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-2 text-sm">
        <Link href="/aggregator" className="text-accent hover:underline">
          ← Content Aggregator
        </Link>
      </p>
      <PageHeader title="New feed" description="Say what you are looking for, answer a few questions, and the agents start collecting." />
      <Flash error={query.error} notice={query.notice} />
      <FeedWizard initialTopic={(query.topic ?? "").slice(0, 1500)} researchProjectId={/^[0-9a-f-]{36}$/i.test(query.researchProjectId ?? "") ? query.researchProjectId! : ""} defaultEngine={engine} />
    </div>
  );
}
