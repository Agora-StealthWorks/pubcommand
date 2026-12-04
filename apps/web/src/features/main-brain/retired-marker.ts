import type { Prisma } from "@pubcommand/db";

/**
 * A Master Brain note that research took out of the Brain (research/server.ts removeBrainNote) carries
 * `origin_meta.retiredBy = RESEARCH_RETIRED_BY`, and only such notes come back when the research teaches again.
 * Any other restore or delete (staff in the console, agents' restore_notes / delete_notes) clears the marker, so a
 * note staff restored and later deleted themselves is never brought back by the research.
 */
export const RESEARCH_RETIRED_BY = "research-left-brain";

/** Drop the research marker from these notes (no-op for notes without it). Call inside the restore or delete write. */
export async function clearRetiredMarker(tx: Prisma.TransactionClient, noteIds: string[]): Promise<void> {
  if (!noteIds.length) return;
  await tx.$executeRaw`UPDATE main_brain_notes SET origin_meta = origin_meta - 'retiredBy' WHERE id = ANY(${noteIds}::uuid[]) AND origin_meta ->> 'retiredBy' IS NOT NULL`;
}
