"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";

/** Console staff who manage iSpy or Reporting can confirm or reject a send ↔ iSpy email match. */
async function matchStaff(): Promise<string | null> {
  const auth = await readSession();
  if (!auth.user || !auth.session) return null;
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session)) return null;
  return platformCan(staff.role, PLATFORM_PERMISSIONS.manageIspy) || platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting) ? auth.user.id : null;
}

function safeBack(value: FormDataEntryValue | null): string {
  const back = String(value ?? "");
  return back.startsWith("/") && !back.startsWith("//") ? back.slice(0, 2000) : "/reporting/mailings";
}

/** Confirm (it is this send) or reject (it is not: never matched again) a match. */
export async function reviewMailingMatchAction(formData: FormData) {
  const back = safeBack(formData.get("back"));
  const join = back.includes("?") ? "&" : "?";
  const actorId = await matchStaff();
  if (!actorId) redirect(`${back}${join}error=${encodeURIComponent("Only iSpy or Reporting staff can review matches.")}`);
  const id = String(formData.get("matchId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || (decision !== "confirmed" && decision !== "rejected")) redirect(`${back}${join}error=${encodeURIComponent("Unknown match.")}`);
  const match = await platformTx((tx) => tx.mailingIspyMatch.update({ where: { id }, data: { status: decision, reviewedById: actorId, reviewedAt: new Date() }, select: { id: true, sendId: true, ispyEmailId: true } }));
  await appendPlatformAudit({ actorId, action: `reporting.mailings.match_${decision}`, targetType: "mailing_ispy_match", targetId: match.id, metadata: { sendId: match.sendId, ispyEmailId: match.ispyEmailId } });
  redirect(`${back}${join}notice=${encodeURIComponent(decision === "confirmed" ? "Match confirmed." : "Match removed. It will not be made again.")}`);
}
