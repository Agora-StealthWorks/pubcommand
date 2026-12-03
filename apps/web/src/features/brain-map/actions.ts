"use server";

import { loadBrain } from "@/features/brain/context";
import { brainStaff } from "@/features/main-brain/staff";
import { masterMapVersion, orgMapVersion } from "./load";

/** The console map's version, polled to refresh it. Platform staff with the main Brain permission only. */
export async function masterMapVersionAction(): Promise<string> {
  if (!(await brainStaff())) return "";
  return masterMapVersion();
}

/** An organization map's version, polled to refresh it. Anyone who may read that organization's Brain. */
export async function orgMapVersionAction(slug: string): Promise<string> {
  const loaded = await loadBrain(slug);
  if (loaded.kind !== "ok") return "";
  return orgMapVersion(loaded.ctx);
}
