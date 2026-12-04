import { tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { requestCalendarSync, runConnectionSync } from "./connections";

/**
 * After a Calendar save: mark the organization's synced calendars as needing a run and, after the response,
 * run them straight away. If that run is busy or fails, the editorial.calendar-sync job (every minute) picks
 * the request up. Soft-fails: sync never breaks a save.
 */
export function syncCalendarsSoon(organizationId: string): void {
  after(async () => {
    try {
      if (!(await requestCalendarSync(organizationId))) return;
      const connections = await tenantDb(organizationId).calendarSyncConnection.findMany({ where: { status: "active", calendarId: { not: null } }, select: { id: true }, take: 20 });
      for (const c of connections) await runConnectionSync(organizationId, c.id);
    } catch (error) {
      console.warn("[calendar-sync] immediate sync skipped", error);
    }
  });
}
