"use server";

import { allGroups, boardFor } from "./sources";
import { consoleLiveViewer, orgLiveViewer } from "./viewer";
import type { AllGroups, LiveBoard } from "./types";

/** Refreshes for the open boards (the page polls once a minute). Each checks access again. */

export async function refreshOrgGroups(slug: string): Promise<AllGroups> {
  const v = await orgLiveViewer(String(slug).slice(0, 100));
  if (!v.ok) throw new Error(v.error);
  return allGroups(v.viewer);
}

export async function refreshOrgBoard(slug: string, id: string): Promise<LiveBoard> {
  const v = await orgLiveViewer(String(slug).slice(0, 100));
  if (!v.ok) throw new Error(v.error);
  const result = await boardFor(String(id).slice(0, 60), v.viewer, { organizationId: v.promoOrgId });
  if (!result.ok) throw new Error(result.error);
  return result.board;
}

export async function refreshConsoleGroups(): Promise<AllGroups> {
  const v = await consoleLiveViewer();
  if (!v.ok) throw new Error(v.error);
  return allGroups(v.viewer);
}

export async function refreshConsoleBoard(id: string): Promise<LiveBoard> {
  const v = await consoleLiveViewer();
  if (!v.ok) throw new Error(v.error);
  const result = await boardFor(String(id).slice(0, 60), v.viewer, { organizationId: null });
  if (!result.ok) throw new Error(result.error);
  return result.board;
}
