import { Denied } from "@/components/ui";
import { masterMapVersionAction } from "@/features/brain-map/actions";
import { BrainMapView } from "@/features/brain-map/brain-map-view";
import { loadMasterMap } from "@/features/brain-map/load";
import { brainStaff } from "@/features/main-brain/staff";

export const dynamic = "force-dynamic";

/** Master Brain map: everything PubCommand's Brain knows, and which organizations hold each part. Console only. */
export default async function MasterBrainMapPage() {
  if (!(await brainStaff())) return <Denied />;
  const data = await loadMasterMap();
  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight">Brain Map</h1>
      <BrainMapView
        data={data}
        checkVersion={masterMapVersionAction}
        intro="Every star is something the Brain knows, from the whole industry down to single notes. Click a star to see how it connects; color by organization access to see who has each area."
      />
    </div>
  );
}
