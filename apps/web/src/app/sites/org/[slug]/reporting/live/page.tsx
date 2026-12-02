import { refreshOrgGroups } from "@/features/live-reporting/actions";
import { LiveBoardsPage } from "@/features/live-reporting/pages";
import { orgLiveViewer } from "@/features/live-reporting/viewer";

export const dynamic = "force-dynamic";

/** Joe's Live Boards: today's revenue for every group, live. Everyone with Reporting sees every card. */
export default async function OrgLiveBoards({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <LiveBoardsPage viewer={await orgLiveViewer(slug)} refresh={refreshOrgGroups.bind(null, slug)} />;
}
