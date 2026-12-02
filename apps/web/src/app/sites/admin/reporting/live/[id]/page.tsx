import { refreshConsoleBoard } from "@/features/live-reporting/actions";
import { GroupBoardPage } from "@/features/live-reporting/pages";
import { consoleLiveViewer } from "@/features/live-reporting/viewer";

export const dynamic = "force-dynamic";

export default async function ConsoleLiveBoard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GroupBoardPage id={id} viewer={await consoleLiveViewer()} refresh={refreshConsoleBoard.bind(null, id)} />;
}
