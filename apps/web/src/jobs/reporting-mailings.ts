import { defineJob } from "@/lib/jobs/types";
import { nyDate } from "@/features/reporting/fields";
import { matchMailingsToIspy } from "@/features/mailings/ispy-match";
import { captureMailings, relinkMailings } from "@/features/mailings/sync";
import { ensureMailingsNotes } from "@/features/mailings/teach";

/**
 * Reporting → Mailings: read the Agora mailing data sheet at 6:15 AM Eastern, link sends that are not linked yet, and
 * match the last 10 days of sends to iSpy emails (emails can arrive after the sheet).
 */
export const reportingMailings = defineJob({
  name: "reporting.mailings",
  description: "Read the Agora mailing data sheet and match sends to iSpy emails (Reporting → Mailings).",
  schedule: "15 6 * * *",
  timeoutMs: 10 * 60_000,
  async run(ctx) {
    const capture = await captureMailings({ trigger: ctx.trigger });
    if (capture.status === "FAILED") throw new Error(capture.message);
    const relinked = await relinkMailings();
    const matched = await matchMailingsToIspy({ since: nyDate(new Date(), -10) });
    // The first read teaches the Brain at once; after that the Monday job (mailings.teach) keeps the notes current.
    // Never fails the read: the sends are saved already, and the Monday job tries again.
    const taught = await ensureMailingsNotes().catch((error: unknown) => {
      ctx.log(`First Send results notes failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    return { capture: capture.status, sends: capture.sends, relinked: relinked.linked, matched, taught: taught?.notes ?? null };
  },
});
