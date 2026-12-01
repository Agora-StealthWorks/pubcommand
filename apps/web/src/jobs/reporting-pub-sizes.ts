import { defineJob } from "@/lib/jobs/types";
import { capturePubSizes } from "@/features/reporting/pub-sizes";

/** Saves today's publication list sizes from the daily sheet (Reporting → Publication size). Hourly; the day's latest read wins. */
export const reportingPubSizes = defineJob({
  name: "reporting.pub-sizes",
  description: "Save today's publication list sizes (Reporting → Publication size).",
  schedule: "17 * * * *",
  timeoutMs: 5 * 60_000,
  async run(ctx) {
    const result = await capturePubSizes({ trigger: ctx.trigger });
    if (result.status === "FAILED") throw new Error(result.message);
    return { status: result.status, rows: result.rows, date: result.date };
  },
});
