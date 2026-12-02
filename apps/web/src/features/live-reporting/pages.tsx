import { Denied } from "@/components/ui";
import { AllGroupsBoard, BoardMessage, GroupBoard } from "./boards";
import { allGroups, boardFor, sourceName } from "./sources";
import type { ViewerResult } from "./viewer";
import type { AllGroups, LiveBoard } from "./types";

/** Server halves of Joe's Live Boards, shared by the organization app and the console. */

export async function LiveBoardsPage({ viewer, refresh }: { viewer: ViewerResult; refresh: () => Promise<AllGroups> }) {
  if (!viewer.ok) return <Denied title={viewer.error} />;
  const data = await allGroups(viewer.viewer);
  return <AllGroupsBoard initial={data} refresh={refresh} boardBase="/reporting/live" />;
}

const NOTE = (name: string) =>
  `${name} only. Every figure is today's order flow from the group's live order feed, in Eastern time. Publications, offers and promo codes are revenue breakdowns of the same orders. A promo code that is in Promo Analyzer links to its promo. Figures refresh about once a minute.`;

export async function GroupBoardPage({ id, viewer, refresh }: { id: string; viewer: ViewerResult; refresh: () => Promise<LiveBoard> }) {
  if (!viewer.ok) return <Denied title={viewer.error} />;
  const result = await boardFor(id, viewer.viewer, { organizationId: viewer.promoOrgId });
  if (!result.ok) return <BoardMessage title={result.row ? sourceName(result.row) : "Live board"} message={result.error} backHref="/reporting/live" />;
  const name = sourceName(result.row);
  return <GroupBoard id={result.row.id} name={name} initial={result.board} refresh={refresh} backHref="/reporting/live" note={NOTE(name)} />;
}
