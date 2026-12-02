"use server";

import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { isSmsApiUrl, listCodesOf, publicationSmsProblems } from "../../../../../modules/funnels/sms";
import { UUID, pubsetupAction, withMessage } from "./guard";

function field(formData: FormData, key: string, max: number): string | null {
  const value = String(formData.get(key) ?? "").trim().slice(0, max);
  return value || null;
}

function link(formData: FormData, key: string): string | null {
  const value = field(formData, key, 1000);
  return value && /^https?:\/\//i.test(value) ? value : null;
}

/**
 * Publication Setup → Integrations → SMS signup. Each publication's own account:
 * nothing here is shared across the organization or the platform.
 */
export async function savePublicationSms(formData: FormData) {
  const id = String(formData.get("publicationId") ?? "").trim();
  const back = UUID.test(id) ? `/settings/publication-setup/integrations/${id}` : "/settings/publication-setup/integrations";
  const ctx = await pubsetupAction(back);
  const db = tenantDb(ctx.resolved.id);
  const pub = UUID.test(id) ? await db.calendarPublication.findFirst({ where: { id, brandId: ctx.brand.id }, select: { id: true } }) : null;
  if (!pub) redirect(withMessage("/settings/publication-setup/integrations", "error", "That publication no longer exists."));

  const apiUrl = field(formData, "smsApiUrl", 500);
  if (apiUrl && !isSmsApiUrl(apiUrl)) redirect(withMessage(back, "error", "The API address must be a public https:// address."));
  const data = {
    smsEnabled: formData.get("smsEnabled") === "on",
    smsApiUrl: apiUrl,
    smsSystem: field(formData, "smsSystem", 60),
    smsListCodes: listCodesOf(field(formData, "smsListCodes", 300)).join(", ") || null,
    smsSourceCode: field(formData, "smsSourceCode", 60),
    smsCampaignName: field(formData, "smsCampaignName", 120),
    smsCompanyName: field(formData, "smsCompanyName", 120),
    smsProgramName: field(formData, "smsProgramName", 120),
    smsPrivacyUrl: link(formData, "smsPrivacyUrl"),
    smsTermsUrl: link(formData, "smsTermsUrl"),
    updatedById: ctx.actorId,
  };
  const problems = publicationSmsProblems(data);
  if (data.smsEnabled && problems.length) redirect(withMessage(back, "error", `Not switched on yet: ${problems.join(" ")}`));
  await db.calendarPublication.updateMany({ where: { id: pub.id }, data });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "pubsetup.publication.sms_integration_saved", targetType: "calendar_publication", targetId: pub.id, metadata: { enabled: data.smsEnabled } });
  redirect(withMessage(back, "notice", data.smsEnabled ? "SMS signup saved and switched on. Funnel SMS forms that pick this publication now send their sign-ups here." : "SMS signup saved. It is switched off, so sign-ups stay in PubCommand."));
}
