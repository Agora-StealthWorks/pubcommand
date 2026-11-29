import { rawPrisma, tenantDb } from "@pubcommand/db";
import { byOrg, trackJobBrands } from "@/features/trackrecord/job-scope";
import { teachRecord } from "@/features/trackrecord/record/brain";
import { syncService } from "@/features/trackrecord/record/sync";
import { defineJob } from "@/lib/jobs/types";

/** Re-read every tracked publication from the shared Airtable or its Google Sheet, then refresh its Brain note. */
export const performanceRecordSync = defineJob({
  name: "performance.record-sync",
  description: "Track Record: re-read every publication's trades from the shared Airtable or its Google Sheet.",
  schedule: "40 * * * *",
  timeoutMs: 30 * 60 * 1000,
  async run() {
    const rows = await rawPrisma().trackRecordService.findMany({ where: { source: { in: ["AIRTABLE", "GSHEET"] } }, select: { organizationId: true, brandId: true } });
    const brands = await trackJobBrands(byOrg(rows));
    let synced = 0;
    let failed = 0;
    let trades = 0;
    for (const brand of brands) {
      const db = tenantDb(brand.organizationId);
      const services = await db.trackRecordService.findMany({ where: { brandId: brand.brandId, source: { in: ["AIRTABLE", "GSHEET"] } } });
      const publications = await db.calendarPublication.findMany({ where: { id: { in: services.map((s) => s.publicationId) } }, select: { id: true, code: true, name: true } });
      const byId = new Map(publications.map((p) => [p.id, p]));
      for (const service of services) {
        const result = await syncService(brand.organizationId, service);
        if (!result.ok) {
          failed += 1;
          continue;
        }
        synced += 1;
        trades += result.trades;
        const publication = byId.get(service.publicationId);
        if (publication) await teachRecord(brand.organizationId, service, publication, service.createdById);
      }
    }
    return { publications: synced + failed, synced, failed, trades };
  },
});
