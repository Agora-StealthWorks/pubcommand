"use server";

import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { matchReviewer } from "./review-auth";

function safeBack(value: FormDataEntryValue | null): string {
  const back = String(value ?? "");
  return back.startsWith("/") && !back.startsWith("//") ? back.slice(0, 2000) : "/reporting/mailings";
}

/** Confirm (it is this send), reject (it is not: never matched again) or put back (a rejected match returns as a possible match). */
export async function reviewMailingMatchAction(formData: FormData) {
  const back = safeBack(formData.get("back"));
  const join = back.includes("?") ? "&" : "?";
  const actorId = await matchReviewer();
  if (!actorId) redirect(`${back}${join}error=${encodeURIComponent("Only iSpy or Reporting staff can review matches.")}`);
  const id = String(formData.get("matchId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["confirmed", "rejected", "review"].includes(decision)) redirect(`${back}${join}error=${encodeURIComponent("Unknown match.")}`);
  const match = await platformTx((tx) => tx.mailingIspyMatch.update({ where: { id }, data: { status: decision, reviewedById: actorId, reviewedAt: new Date() }, select: { id: true, sendId: true, ispyEmailId: true } }));
  await appendPlatformAudit({ actorId, action: `reporting.mailings.match_${decision === "review" ? "restored" : decision}`, targetType: "mailing_ispy_match", targetId: match.id, metadata: { sendId: match.sendId, ispyEmailId: match.ispyEmailId } });
  redirect(`${back}${join}notice=${encodeURIComponent(decision === "confirmed" ? "Match confirmed." : decision === "review" ? "Match put back as a possible match." : "Match removed. It will not be made again. Undo it on the send's page.")}`);
}
