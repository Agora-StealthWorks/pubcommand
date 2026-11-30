import { defineJob } from "@/lib/jobs/types";
import { captureDaily } from "@/features/reporting/sync";

/**
 * Saves the Agora daily sales sheet before it is wiped. Hourly, so a late refresh is still caught; an unchanged
 * sheet costs one read and writes nothing.
 */
export const reportingSalesCapture = defineJob({
  name: "reporting.sales-capture",
  description: "Save the Agora daily sales sheet (Reporting) before it refreshes.",
  schedule: "11 * * * *",
  timeoutMs: 10 * 60_000,
  async run(ctx) {
    const result = await captureDaily({ trigger: ctx.trigger });
    ctx.log(result.message);
    if (result.status === "FAILED") throw new Error(result.message);
    return { status: result.status, rows: result.rows, dates: result.dates.length };
  },
});
