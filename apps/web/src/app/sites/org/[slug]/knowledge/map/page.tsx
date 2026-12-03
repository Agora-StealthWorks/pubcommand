import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { orgMapVersionAction } from "@/features/brain-map/actions";
import { BrainMapView } from "@/features/brain-map/brain-map-view";
import { loadOrgMap } from "@/features/brain-map/load";
import { loadBrain } from "@/features/brain/context";

export const dynamic = "force-dynamic";

/** The organization's Brain Map: only what this organization's Brain can see. */
export default async function BrainMapPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const loaded = await loadBrain(slug);
  if (loaded.kind === "missing") notFound();
  if (loaded.kind === "denied") return <Denied title={loaded.title} />;
  const { ctx } = loaded;
  const data = await loadOrgMap(ctx);
  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight">Brain Map</h1>
      <BrainMapView
        data={data}
        checkVersion={orgMapVersionAction.bind(null, slug)}
        intro={`Everything the ${ctx.scopeLabel} knows: your brands, publications, gurus, promos and notes, with the industry knowledge and market promos shared with you. Click a star to see how it connects and open its files.`}
      />
    </div>
  );
}
