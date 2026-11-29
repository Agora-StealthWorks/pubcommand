import { defineJob } from "@/lib/jobs/types";
import { stepHistoryImport } from "@/features/reporting/sync";

/** Carries on the Reporting history import (started on Reporting → Sources) in blocks until the sheet is done. */
export const reportingSalesHistory = defineJob({
  name: "reporting.sales-history",
  description: "Continue the Agora sales history import while one is running (Reporting → Sources).",
  schedule: "*/5 * * * *",
  timeoutMs: 6 * 60_000,
  async run() {
    const result = await stepHistoryImport({ budgetMs: 4 * 60_000 });
    return { status: result.status, rows: result.rows, nextRow: result.nextRow };
  },
});
