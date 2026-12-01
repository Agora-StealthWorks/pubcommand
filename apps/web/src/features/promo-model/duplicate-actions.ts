"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { ReviewError, resolveDuplicateFlag, type Decision } from "./duplicate-review";

const BACK = "/promo-model/duplicates";
const enc = encodeURIComponent;
const field = (formData: FormData, key: string, max = 100) => String(formData.get(key) ?? "").trim().slice(0, max);
const DONE: Record<Decision, string> = {
  merge: "Merged: the other promo now points at the one you kept.",
  version: "Linked as a version: its copy is now a version of the promo you kept.",
  not_duplicate: "Marked not a duplicate. This pair will not be flagged again.",
};

/**
 * Console → Promo model → Duplicates: merge, link as version, or not a duplicate. Needs Reporting access (to see the
 * page) and Master Brain access (it changes the platform promo record). Audited as `promo.duplicate_resolved`.
 */
export async function resolveDuplicateFlagAction(formData: FormData) {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain)) {
    redirect(`${BACK}?error=${enc("You do not have permission to review duplicates.")}`);
  }
  const decision = field(formData, "decision", 20);
  if (decision !== "merge" && decision !== "version" && decision !== "not_duplicate") redirect(`${BACK}?error=${enc("Choose what to do with this pair.")}`);
  let message: string;
  try {
    await resolveDuplicateFlag({
      flagId: field(formData, "flagId", 40),
      decision,
      actorId: auth.user.id,
      winnerId: field(formData, "winnerId", 40) || null,
      versionStatus: field(formData, "versionStatus", 10) === "live" ? "live" : "retired",
      reason: field(formData, "reason", 500) || null,
    });
    message = DONE[decision];
  } catch (error) {
    if (!(error instanceof ReviewError)) console.error("[promo-model] duplicate review failed", error);
    redirect(`${BACK}?error=${enc(error instanceof ReviewError ? error.message : "Could not save that decision. Nothing was changed.")}`);
  }
  redirect(`${BACK}?notice=${enc(message)}`);
}
