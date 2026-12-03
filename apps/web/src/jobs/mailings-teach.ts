import { defineJob } from "@/lib/jobs/types";
import { runMailingsTeach } from "@/features/mailings/teach";

/**
 * Mondays 6:40 AM Eastern, after the 6:15 mailing read: rewrite the Master Brain's "Send results" notes (per list, per
 * publication, and what good looks like per market) and refresh the notes of iSpy copies whose sends became final.
 */
export const mailingsTeach = defineJob({
  name: "mailings.teach",
  description: "Teach the Master Brain what works on each list from Agora's mailing results (Send results notes).",
  schedule: "40 6 * * 1",
  timeoutMs: 10 * 60_000,
  async run() {
    return runMailingsTeach();
  },
});
