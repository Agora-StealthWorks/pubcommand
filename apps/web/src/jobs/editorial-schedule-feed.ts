import { defineJob } from "@/lib/jobs/types";
import { syncScheduleFeedForAll } from "@/features/calendar/schedule-feed";

/**
 * Keeps every publishing schedule's slots on the Calendar up to its plan-ahead horizon (Indefinite: a rolling window
 * that never ends, topped up here every day), and in step with the schedule. One audit entry per publication that
 * changed. It also runs once on boot (instrumentation.ts).
 */
export const editorialScheduleFeed = defineJob({
  name: "editorial.schedule-feed",
  description: "Put every publishing schedule's slots on the Calendar up to its plan-ahead horizon (Indefinite: a rolling window, topped up daily).",
  schedule: "23 4 * * *",
  timeoutMs: 10 * 60_000,
  async run() {
    return syncScheduleFeedForAll({ reason: "job" });
  },
});
