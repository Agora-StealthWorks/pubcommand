import { refreshConsoleGroups } from "@/features/live-reporting/actions";
import { LiveBoardsPage } from "@/features/live-reporting/pages";
import { consoleLiveViewer } from "@/features/live-reporting/viewer";

export const dynamic = "force-dynamic";

/** Joe's Live Boards in the console: every group, every board (feeds are set up on Sources). */
export default async function ConsoleLiveBoards() {
  return <LiveBoardsPage viewer={await consoleLiveViewer()} refresh={refreshConsoleGroups} />;
}
