"use server";

/**
 * Console → Promo Model → Playground.
 * - Run: queue a reader comparison and start the job. Needs the page's permission (Reporting access). Refused when the
 *   estimate is over the run's cap or the monthly budget, when the person did not confirm the cost shown, or when a
 *   model is not on OpenRouter. The monthly budget is checked again with the insert, in one transaction under a lock,
 *   so two quick submits cannot both pass. The picked models' prices are saved on the run. Logged as `promo_model.experiment_started` on `promo_model_experiment`.
 * - Monthly budget: platform admins only; logged as `promo_model.playground_budget_set` on `platform_setting`.
 */
import { listOpenRouterModels, openRouterConfigured, type OpenRouterModel } from "@pubcommand/ai";
import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { BUDGET_SETTING, monthToDate, readMonthlyBudget, writeMonthlyBudget } from "./budget";
import { prepareRun, pricingOf } from "./prepare";
import { createExperiment, PlaygroundBudgetError, productionModelVersion } from "./run";
import { loadPlaygroundSet } from "./sample";

const PATH = "/promo-model/playground";
const fail = (message: string): never => redirect(`${PATH}?error=${encodeURIComponent(message)}`);
const isAdmin = (role: string) => role === "SUPER_ADMIN" || role === "ADMIN";

async function playgroundStaff() {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user!.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) fail("You do not have permission to use the playground.");
  return { userId: auth.user!.id, role: staff!.role as string };
}

export async function startPlaygroundRun(formData: FormData) {
  const staff = await playgroundStaff();
  // The readings run in the background job, on the background key (else the main key).
  if (!openRouterConfigured("background")) fail("OpenRouter is not set up. Add OPENROUTER_API_BG_KEY or OPENROUTER_API_KEY in Railway.");
  let available: OpenRouterModel[] = [];
  try {
    available = await listOpenRouterModels({ fresh: true });
  } catch {
    fail("Could not read OpenRouter's model list to check the models. Try again in a minute.");
  }
  const [set, spent, budget] = await Promise.all([loadPlaygroundSet(), monthToDate(), readMonthlyBudget()]);
  const prepared = prepareRun({
    get: (key) => (formData.get(key) === null ? null : String(formData.get(key))),
    set,
    available,
    isPlatformAdmin: isAdmin(staff.role),
    monthToDateUsd: spent,
    monthlyBudgetUsd: budget,
  });
  if ("error" in prepared) return fail(prepared.error);

  const modelVersion = await productionModelVersion();
  const allPrices = pricingOf(available);
  const prices = Object.fromEntries([...new Set(Object.values(prepared.config.models))].filter((m) => allPrices[m]).map((m) => [m, allPrices[m]!]));
  let id = "";
  try {
    id = await createExperiment({ hypothesis: prepared.hypothesis, config: { ...prepared.config, modelVersion, prices }, actorId: staff.userId, monthlyBudgetUsd: budget, isPlatformAdmin: isAdmin(staff.role) });
  } catch (error) {
    if (error instanceof PlaygroundBudgetError) fail(error.message);
    throw error;
  }
  const c = prepared.config;
  await appendPlatformAudit({
    actorId: staff.userId,
    action: "promo_model.experiment_started",
    targetType: "promo_model_experiment",
    targetId: id,
    metadata: { stage: c.stage, models: c.models, n: c.sample.n, pool: c.sample.pool, seed: c.sample.seed, runsPerPromo: c.runsPerPromo, estimateUsd: c.estimateUsd, capUsd: c.capUsd, modelVersion },
  });
  const { runJobNow } = await import("@/lib/jobs/runner");
  await runJobNow("promo-model.playground", staff.userId).catch(() => undefined);
  redirect(`${PATH}?notice=${encodeURIComponent(`Run queued: ${c.stage === "screening" ? "screening" : "full test"}, ${c.sample.n} promos × ${c.runsPerPromo} run${c.runsPerPromo === 1 ? "" : "s"}, about $${c.estimateUsd.toFixed(2)}. It reads in the background (about ${prepared.minutes} minutes); this page shows its progress.`)}`);
}

export async function setPlaygroundBudget(formData: FormData) {
  const staff = await playgroundStaff();
  if (!isAdmin(staff.role)) fail("Only a platform admin can change the monthly budget.");
  const usd = Number(formData.get("monthlyBudgetUsd"));
  if (!Number.isFinite(usd) || usd <= 0) fail("Type the monthly budget in dollars.");
  const previous = await readMonthlyBudget();
  const value = await writeMonthlyBudget(usd, staff.userId);
  await appendPlatformAudit({ actorId: staff.userId, action: "promo_model.playground_budget_set", targetType: "platform_setting", targetId: BUDGET_SETTING, metadata: { previous, monthlyBudgetUsd: value } });
  redirect(`${PATH}?notice=${encodeURIComponent(`Monthly playground budget set to $${value}.`)}`);
}
