import { tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { requestCalendarSync, runConnectionSync } from "./connections";

/** Connections run straight after a save; the job (every minute) does the rest. */
const INLINE_RUNS = 2;

/**
 * After a Calendar save: mark the organization's synced calendars as needing a run and, after the response, run
 * at most INLINE_RUNS of them (the saver's own first) so their calendar updates at once. The editorial.calendar-sync
 * job picks up the others within a minute. Back-offs still apply. Soft-fails: sync never breaks a save.
 */
export function syncCalendarsSoon(organizationId: string, actorId: string): void {
  after(async () => {
    try {
      if (!(await requestCalendarSync(organizationId))) return;
      const connections = await tenantDb(organizationId).calendarSyncConnection.findMany({ where: { status: "active", calendarId: { not: null } }, select: { id: true, userId: true }, orderBy: { lastSyncedAt: "asc" }, take: 50 });
      const ordered = [...connections.filter((c) => c.userId === actorId), ...connections.filter((c) => c.userId !== actorId)].slice(0, INLINE_RUNS);
      for (const c of ordered) await runConnectionSync(organizationId, c.id);
    } catch (error) {
      console.warn("[calendar-sync] immediate sync skipped", error);
    }
  });
}
