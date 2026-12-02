import { defineJob } from "@/lib/jobs/types";
import { snapshotAll } from "@/features/live-reporting/sources";

/** Saves each connected group's live board at the end of the Eastern day (Joe's Live Boards) into live_order_snapshots. */
export const liveReportingSnapshot = defineJob({
  name: "reporting.live-snapshot",
  description: "Save today's live boards (Reporting → Joe's Live Boards) at 11:55 PM Eastern.",
  schedule: "55 23 * * *",
  timeoutMs: 5 * 60_000,
  async run() {
    const result = await snapshotAll();
    if (result.failed.length && !result.saved.length) throw new Error(result.failed.map((f) => `${f.id}: ${f.error}`).join("; "));
    return { saved: result.saved, failed: result.failed };
  },
});
