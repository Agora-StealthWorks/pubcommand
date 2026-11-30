"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { runPromoModelBrain } from "./run-brain";

/**
 * Console → Promo model → Update Brain notes: run the promo-model.brain job now. Needs Reporting access (to see the
 * page) and Master Brain access (it writes Brain notes).
 */
export async function updatePromoModelBrainNotes() {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain)) {
    redirect("/promo-model?error=You do not have permission to update Brain notes.");
  }
  let message: string;
  try {
    const result = await runPromoModelBrain();
    await appendPlatformAudit({
      actorId: auth.user.id,
      action: "promo_model.brain_notes_updated",
      targetType: "main_brain_note",
      targetId: result.modelCardId,
      metadata: { month: result.month, created: result.created, updated: result.updated, unchanged: result.unchanged, kept: result.kept, measured: result.measured, alarms: result.alarms },
    });
    message = `Brain notes updated for ${result.month}: ${result.created} new, ${result.updated} updated, ${result.unchanged} unchanged${result.kept ? `, ${result.kept} kept because staff edited them` : ""}.`;
  } catch (error) {
    console.error("[promo-model] brain notes update failed", error);
    redirect(`/promo-model?error=${encodeURIComponent("Could not update the Brain notes. Try again, or check Usage → Jobs.")}`);
  }
  redirect(`/promo-model?notice=${encodeURIComponent(message)}`);
}

/**
 * Console → Promo model → Fill promo record: start the promo-model.backfill job (additive, idempotent). Needs
 * Reporting access (to see the page) and the right to run jobs. The counts appear in Usage → Jobs.
 */
export async function startPromoModelBackfill() {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageJobs)) {
    redirect("/promo-model?error=You do not have permission to run jobs.");
  }
  const { runJobNow } = await import("@/lib/jobs/runner");
  const result = await runJobNow("promo-model.backfill", auth.user.id);
  if (result.ok) await appendPlatformAudit({ actorId: auth.user.id, action: "promo_model.backfill_started", targetType: "job", targetId: "promo-model.backfill" });
  redirect(
    result.ok
      ? `/promo-model?notice=${encodeURIComponent("Filling the promo record. It adds codes, versions and the training readings and changes nothing else; the counts appear in Usage → Jobs.")}`
      : `/promo-model?error=${encodeURIComponent(result.reason ?? "Could not start.")}`,
  );
}
