import { defineJob } from "@/lib/jobs/types";
import { backfillMailDates } from "@/features/reporting/sync";

/**
 * Fills in the Mail date of sales saved before the sheet's "Month(Promo Mail Date)" column was read (it was kept
 * with each row as an unmapped column), 50,000 rows at a time. Once every row has one, a run changes nothing.
 */
export const reportingMailDateBackfill = defineJob({
  name: "reporting.mail-date-backfill",
  description: "Fill in Reporting's Mail date from the Month(Promo Mail Date) column kept with older rows.",
  schedule: "*/10 * * * *",
  timeoutMs: 8 * 60_000,
  async run() {
    return backfillMailDates({ budgetMs: 4 * 60_000 });
  },
});
