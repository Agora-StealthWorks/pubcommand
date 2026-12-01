/**
 * Reader playground: the monthly budget (platform setting `promo_model.playground`, default $50 a month) and
 * month-to-date spend. A run that would take the month over the budget is refused unless a platform admin raises it.
 */
import { platformTx, rawPrisma } from "@pubcommand/db";
import { DEFAULT_MONTHLY_BUDGET_USD, MAX_MONTHLY_BUDGET_USD } from "./cost";
import { EXPERIMENT_KIND, type ExperimentConfig, type ExperimentMetrics } from "./run-config";

export const BUDGET_SETTING = "promo_model.playground";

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

/**
 * Spend this calendar month (UTC): what finished runs actually cost, plus, for runs still queued or reading, the larger
 * of their estimate and what they have spent so far (money already committed).
 */
export function committedSpend(rows: readonly { createdAt: Date; config: Pick<ExperimentConfig, "estimateUsd">; metrics: Pick<ExperimentMetrics, "status" | "costUsd"> }[], now = new Date()): number {
  const month = now.toISOString().slice(0, 7);
  return rows
    .filter((r) => r.createdAt.toISOString().slice(0, 7) === month)
    .reduce((s, r) => s + (r.metrics.status === "queued" || r.metrics.status === "running" ? Math.max(r.metrics.costUsd ?? 0, r.config.estimateUsd ?? 0) : (r.metrics.costUsd ?? 0)), 0);
}

export async function monthToDate(now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await platformTx((tx) =>
    tx.promoModelExperiment.findMany({ where: { createdAt: { gte: start }, config: { path: ["kind"], equals: EXPERIMENT_KIND } }, select: { createdAt: true, config: true, metrics: true } }),
  );
  return committedSpend(rows.map((r) => ({ createdAt: r.createdAt, config: r.config as unknown as ExperimentConfig, metrics: r.metrics as unknown as ExperimentMetrics })), now);
}
