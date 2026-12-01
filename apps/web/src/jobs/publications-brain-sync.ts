import { defineJob } from "@/lib/jobs/types";
import { syncAllRecordNotes } from "@/features/publications/brain-notes";

/**
 * Publications: the Master Brain note of every registry record (publisher, brand, publication, guru), keyed
 * `registry:<type>:<id>`, is rewritten when it changed (new counts, Setup details, relations) and removed when its
 * record is gone. Notes staff edited by hand are skipped and counted. Saves rewrite notes right away; this is the
 * nightly catch-up. Runs after the registry link job.
 */
export const publicationsBrainSync = defineJob({
  name: "publications.brain-sync",
  description: "Publications: rewrite each publisher, brand, publication and guru's Master Brain note when it changed (staff-edited notes are skipped).",
  schedule: "41 4 * * *",
  timeoutMs: 45 * 60_000,
  async run(ctx) {
    const result = await syncAllRecordNotes();
    ctx.log(`Record notes: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged, ${result.skipped_edited} skipped (edited by staff), ${result.removed} removed.`);
    return result;
  },
});
