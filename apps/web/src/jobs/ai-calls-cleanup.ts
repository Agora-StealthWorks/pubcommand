import { platformTx, Prisma } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";

const DAY = 86_400_000;

/** Keeps AI request records small: the request copy and answer are cleared after 30 days, rows removed after 180. */
export const aiCallsCleanup = defineJob({
  name: "ai.calls-cleanup",
  description: "Clear AI request copies and answers older than 30 days and remove AI request records older than 180 days (Console → AI Models).",
  schedule: "35 4 * * *",
  async run() {
    const now = Date.now();
    return platformTx(async (tx) => ({
      cleared: (await tx.aiCall.updateMany({ where: { createdAt: { lt: new Date(now - 30 * DAY) }, OR: [{ request: { not: Prisma.DbNull } }, { output: { not: null } }] }, data: { request: Prisma.DbNull, output: null, replayable: false } })).count,
      removed: (await tx.aiCall.deleteMany({ where: { createdAt: { lt: new Date(now - 180 * DAY) } } })).count,
    }));
  },
});
