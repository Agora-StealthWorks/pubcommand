/**
 * Marks the rest of a transaction as a system write, not a person's edit: the calendar_issues trigger
 * (calendar_issues_schedule_touch) then neither marks schedule-linked items as edited nor records a skip. Used by
 * the schedule feed and by registry rewrites that repoint calendar items (guru and list merges and removals).
 * Transaction-local: it ends with the transaction.
 */
export async function markSystemWrite(tx: { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => unknown }): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.schedule_feed', 'on', true)`;
}
