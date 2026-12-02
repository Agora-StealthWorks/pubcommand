import { defineJob } from "@/lib/jobs/types";
import { capturePubSizes } from "@/features/reporting/pub-sizes";

/** Saves today's publication list sizes from the daily sheet (Reporting → Pub Size): 7:30 AM Eastern, retried at 8:30 and 9:30 until today is saved. */
export const reportingPubSizes = defineJob({
  name: "reporting.pub-sizes",
  description: "Save today's publication list sizes (Reporting → Publication size).",
  schedule: "30 7-9 * * *",
  timeoutMs: 5 * 60_000,
  async run(ctx) {
    const result = await capturePubSizes({ trigger: ctx.trigger, oncePerDay: ctx.trigger !== "manual" });
    if (result.status === "FAILED") throw new Error(result.message);
    return { status: result.status, rows: result.rows, date: result.date };
  },
});
