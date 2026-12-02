import { refreshOrgBoard } from "@/features/live-reporting/actions";
import { GroupBoardPage } from "@/features/live-reporting/pages";
import { orgLiveViewer } from "@/features/live-reporting/viewer";

export const dynamic = "force-dynamic";

/** One group's live board. A locked board opens only for members of its organization. */
export default async function OrgLiveBoard({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <GroupBoardPage id={id} viewer={await orgLiveViewer(slug)} refresh={refreshOrgBoard.bind(null, slug, id)} />;
}
