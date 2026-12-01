/**
 * Reader playground: the monthly budget (platform setting `promo_model.playground`, default $50 a month) and
 * month-to-date spend. A run that would take the month over the budget is refused unless a platform admin raises it.
 *
 * Spend is counted by the month it was spent, not the month a run was created: every save of a run's progress adds
 * what its readings cost since the last save to a monthly spend ledger (platform setting
 * `promo_model.playground_spend`, `{ "YYYY-MM": usd }`, in the same transaction as the run's row). Month-to-date =
 * this month's ledger + what queued and running runs may still spend (their estimate minus what they have spent).
 */
import { platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { DEFAULT_MONTHLY_BUDGET_USD, MAX_MONTHLY_BUDGET_USD } from "./cost";
import { EXPERIMENT_KIND, type ExperimentConfig, type ExperimentMetrics } from "./run-config";

export const BUDGET_SETTING = "promo_model.playground";
export const SPEND_LEDGER_SETTING = "promo_model.playground_spend";

export async function readMonthlyBudget(): Promise<number> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: BUDGET_SETTING } }).catch(() => null);
  const v = Number((row?.value as { monthlyBudgetUsd?: unknown } | null)?.monthlyBudgetUsd);
  return Number.isFinite(v) && v > 0 ? Math.min(v, MAX_MONTHLY_BUDGET_USD) : DEFAULT_MONTHLY_BUDGET_USD;
}

export async function writeMonthlyBudget(usd: number, actorId: string): Promise<number> {
  const value = Math.min(MAX_MONTHLY_BUDGET_USD, Math.max(1, Math.round(usd)));
  await rawPrisma().platformSetting.upsert({
    where: { key: BUDGET_SETTING },
    create: { key: BUDGET_SETTING, value: { monthlyBudgetUsd: value }, updatedById: actorId },
    update: { value: { monthlyBudgetUsd: value }, updatedById: actorId },
  });
  return value;
}

/** "YYYY-MM" (UTC). */
export const monthKey = (at: Date) => at.toISOString().slice(0, 7);

/**
 * Month-to-date spend: what the ledger says was spent this month, plus, for runs still queued or reading, what they
 * may still spend (estimate minus spent so far; money already committed).
 */
export function committedSpend(ledgerMonthUsd: number, active: readonly { config: Pick<ExperimentConfig, "estimateUsd">; metrics: Pick<ExperimentMetrics, "status" | "costUsd"> }[]): number {
  const outstanding = active
    .filter((r) => r.metrics.status === "queued" || r.metrics.status === "running")
    .reduce((s, r) => s + Math.max(0, (r.config.estimateUsd ?? 0) - (r.metrics.costUsd ?? 0)), 0);
  return (Number.isFinite(ledgerMonthUsd) ? ledgerMonthUsd : 0) + outstanding;
}

/** Month-to-date spend read inside a transaction (the budget check uses it under its lock). */
export async function monthToDateIn(tx: Prisma.TransactionClient, now = new Date()): Promise<number> {
  const [ledger, active] = await Promise.all([
    tx.platformSetting.findUnique({ where: { key: SPEND_LEDGER_SETTING } }),
    tx.$queryRaw<{ config: unknown; metrics: unknown }[]>`
      SELECT config, metrics FROM promo_model_experiments
      WHERE config->>'kind' = ${EXPERIMENT_KIND} AND metrics->>'status' IN ('queued', 'running')`,
  ]);
  const spent = Number((ledger?.value as Record<string, unknown> | null)?.[monthKey(now)] ?? 0);
  return committedSpend(spent, active.map((r) => ({ config: r.config as ExperimentConfig, metrics: r.metrics as ExperimentMetrics })));
}

export async function monthToDate(now = new Date()): Promise<number> {
  return platformTx((tx) => monthToDateIn(tx, now));
}

/** Add spend to the month's ledger (inside the transaction that saves the run's progress). */
export async function addSpend(tx: Prisma.TransactionClient, usd: number, at = new Date()): Promise<void> {
  if (!(usd > 0)) return;
  const month = monthKey(at);
  await tx.$executeRaw`
    INSERT INTO platform_settings (key, value, updated_at)
    VALUES (${SPEND_LEDGER_SETTING}, jsonb_build_object(${month}::text, ${usd}::float8), now())
    ON CONFLICT (key) DO UPDATE
    SET value = platform_settings.value || jsonb_build_object(${month}::text, coalesce((platform_settings.value->>${month}::text)::float8, 0) + ${usd}::float8),
        updated_at = now()`;
}
