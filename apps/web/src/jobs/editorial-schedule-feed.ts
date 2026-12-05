import { rawPrisma } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { todayIn } from "../../../../modules/editorial/dates";
import { syncScheduleFeed } from "@/features/calendar/schedule-feed";

/**
 * Keeps each publishing schedule with "Add to Calendar" on filled to its plan-ahead horizon (Indefinite: the next
 * one, once the last one is over), and in step with the schedule. One audit entry per publication that changed.
 */
export const editorialScheduleFeed = defineJob({
  name: "editorial.schedule-feed",
  description: "Put publishing schedule slots on the Calendar (Add to Calendar) up to each schedule's plan-ahead horizon.",
  schedule: "23 4 * * *",
  timeoutMs: 10 * 60_000,
  async run() {
    const orgs = await rawPrisma().organization.findMany({ where: { suspendedAt: null }, select: { id: true } });
    const today = todayIn();
    const total = { organizations: orgs.length, publications: 0, created: 0, moved: 0, updated: 0, removed: 0, unlinked: 0 };
    for (const { id } of orgs) {
      const result = await syncScheduleFeed(id, { today, reason: "job" });
      for (const k of ["publications", "created", "moved", "updated", "removed", "unlinked"] as const) total[k] += result[k];
    }
    return total;
  },
});
