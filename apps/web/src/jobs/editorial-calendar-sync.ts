import { organizationsWithModule } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { dueConnections, runConnectionSync } from "@/features/calendar/sync/connections";

/**
 * Calendar sync to Microsoft 365 and Google calendars: every minute, run each connected calendar that a save
 * asked to sync (or that has not been checked for 15 minutes). Cheap when nothing is due: one query.
 */
export const editorialCalendarSync = defineJob({
  name: "editorial.calendar-sync",
  description: "Push Calendar changes to connected Microsoft 365 and Google calendars (within a minute of a save).",
  schedule: "* * * * *",
  timeoutMs: 10 * 60_000,
  async run({ scheduledFor }) {
    const due = await dueConnections(new Date(Math.max(Date.now(), scheduledFor.getTime())));
    if (!due.length) return { due: 0 };
    const on = await organizationsWithModule([...new Set(due.map((d) => d.organizationId))], "editorial");
    const total = { due: due.length, ran: 0, created: 0, updated: 0, deleted: 0, failed: 0, errors: 0 };
    for (const c of due) {
      if (!on.has(c.organizationId)) continue;
      const result = await runConnectionSync(c.organizationId, c.id);
      if (result.skipped) continue;
      total.ran += 1;
      total.created += result.created;
      total.updated += result.updated;
      total.deleted += result.deleted;
      total.failed += result.failed;
      if (result.error) total.errors += 1;
    }
    return total;
  },
});
