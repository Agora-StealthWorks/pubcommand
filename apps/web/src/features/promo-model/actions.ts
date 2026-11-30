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
