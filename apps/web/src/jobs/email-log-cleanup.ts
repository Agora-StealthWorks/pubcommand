import { purgeOldEmailLog } from "@/features/email-log/store";
import { defineJob } from "@/lib/jobs/types";

/** Keeps the email log to 180 days: recipients' addresses aren't kept longer than needed. */
export const emailLogCleanup = defineJob({
  name: "platform.email-log-cleanup",
  description: "Delete email log entries (and their opens and clicks) older than 180 days.",
  schedule: "25 3 * * *",
  async run() {
    return { deleted: await purgeOldEmailLog() };
  },
});
