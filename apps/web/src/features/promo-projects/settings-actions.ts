"use server";

import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { PLATFORM_EMAIL_KIND, cleanRecipients } from "../../../../../modules/copy-tools/platform";
import { cleanColor, cleanStageName } from "../../../../../modules/editorial/projects";
import { calendarSettingsContext, settingsBrand, type CalendarSettingsViewer } from "./settings-context";
import { saveStageList, adoptDefaultStageList, adoptOwnStageList } from "./stage-settings";
import { raceMessage } from "./race";

const PAGE = "/settings/calendar";

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function back(brandId: string | null, hash: string, message: { error?: string; notice?: string }, extra: Record<string, string> = {}): never {
  const params = new URLSearchParams({ brand: brandId ?? "default", ...extra });
  if (message.error) params.set("error", message.error);
  if (message.notice) params.set("notice", message.notice);
  redirect(`${PAGE}?${params.toString()}${hash}`);
}

async function viewerFor(formData: FormData, need: "stages" | "email"): Promise<{ viewer: CalendarSettingsViewer; brandId: string | null }> {
  const viewer = await calendarSettingsContext();
  if (!viewer) redirect("/settings");
  const { brandId } = settingsBrand(viewer, text(formData, "brand", 40));
  if (need === "stages" && !viewer.canStages) back(brandId, "#stages", { error: "Only an admin can change the promo project stages." });
  if (need === "email" && !viewer.canEmail) back(brandId, "#email", { error: "Only an admin can change the copy platform email." });
  return { viewer, brandId };
}

// ── Promo project stages ──────────────────────────────────────────────────────────────────────────────────────

/** Save the list as shown: names, colors, flags, order (the Order numbers), new stage, removed stages and targets. */
export async function saveStagesAction(formData: FormData) {
  const { viewer, brandId } = await viewerFor(formData, "stages");
  const count = Math.min(60, Number(text(formData, "rows", 4)) || 0);
  const launch = text(formData, "launch", 10);
  const rows: { at: number; order: number; row: Parameters<typeof saveStageList>[0]["rows"][number] }[] = [];
  const targets: Record<string, string> = {};
  let removing = false;
  for (let i = 0; i < count; i += 1) {
    const id = text(formData, `id_${i}`, 40) || null;
    const name = cleanStageName(formData.get(`name_${i}`));
    // The blank "add a stage" row is skipped when left empty.
    if (!id && !name) continue;
    if (id && formData.get(`remove_${i}`) === "1") {
      removing = true;
      const target = text(formData, `target_${i}`, 40);
      if (target) targets[id] = target;
      continue;
    }
    rows.push({
      at: i,
      order: Number(text(formData, `order_${i}`, 4)) || i + 1,
      row: {
        id,
        name,
        color: cleanColor(formData.get(`color_${i}`)),
        isLaunch: launch === String(i),
        opensCopy: formData.get(`opens_${i}`) === "1",
        isClosed: formData.get(`closed_${i}`) === "1",
        autoAnalyze: formData.get(`auto_${i}`) === "1",
      },
    });
  }
  if (removing) await assertAgentMay("delete", "editorial");
  rows.sort((a, b) => a.order - b.order || a.at - b.at);
  const result = await saveStageList({ organizationId: viewer.organizationId, brandId, actorId: viewer.actorId, rows: rows.map((r) => r.row), targets });
  if (!result.ok) back(brandId, "#stages", { error: result.error });
  back(brandId, "#stages", { notice: result.moved ? `Stages saved. ${result.moved} project${result.moved === 1 ? "" : "s"} moved to the stage you picked.` : "Stages saved." });
}

/** A brand starts its own stage list (a copy of the organization default). */
export async function ownStagesAction(formData: FormData) {
  const { viewer, brandId } = await viewerFor(formData, "stages");
  if (!brandId) back(null, "#stages", { error: "Pick a brand first." });
  const result = await adoptOwnStageList({ organizationId: viewer.organizationId, brandId, actorId: viewer.actorId });
  if (!result.ok) back(brandId, "#stages", { error: result.error });
  back(brandId, "#stages", { notice: "This brand now has its own stage list, copied from the organization default." });
}

/** A brand goes back to the organization default list; its projects' stages are mapped (by name or as picked). */
export async function defaultStagesAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const { viewer, brandId } = await viewerFor(formData, "stages");
  if (!brandId) back(null, "#stages", { error: "Pick a brand first." });
  const picked: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("map_") && typeof value === "string" && value) picked[key.slice(4)] = value;
  }
  const result = await adoptDefaultStageList({ organizationId: viewer.organizationId, brandId, actorId: viewer.actorId, picked });
  if (!result.ok) back(brandId, "#stages", { error: result.error }, { mapping: "1" });
  back(brandId, "#stages", { notice: "This brand uses the organization's stage list again." });
}

// ── Copy platform email ───────────────────────────────────────────────────────────────────────────────────────

export async function saveCopyEmailAction(formData: FormData) {
  const { viewer, brandId } = await viewerFor(formData, "email");
  const recipients = cleanRecipients(text(formData, "recipients", 4000));
  if (recipients.invalid.length) back(brandId, "#email", { error: `Not an email address: ${recipients.invalid.slice(0, 3).join(", ")}.` });
  const db = tenantDb(viewer.organizationId);
  const existing = await db.calendarEmailTemplate.findFirst({ where: { brandId, kind: PLATFORM_EMAIL_KIND }, select: { id: true } });
  const data = { subject: text(formData, "subject", 300), body: text(formData, "body", 8000), recipients: recipients.valid, enabled: true, updatedById: viewer.actorId };
  let id = existing?.id;
  try {
    if (existing) await db.calendarEmailTemplate.updateMany({ where: { id: existing.id }, data });
    else id = (await db.calendarEmailTemplate.create({ data: { organizationId: viewer.organizationId, brandId, kind: PLATFORM_EMAIL_KIND, ...data }, select: { id: true } })).id;
  } catch (error) {
    // Two saves at once (the first made the row) or the brand was just removed.
    const message = raceMessage(error);
    if (!message) throw error;
    back(brandId, "#email", { error: message });
  }
  // Recipient count only: never the addresses.
  await appendOrgAudit(viewer.organizationId, {
    actorId: viewer.actorId,
    action: "copy_platform.email_settings",
    targetType: "calendar_email_template",
    targetId: id!,
    metadata: { list: brandId ? "brand" : "organization_default", recipients: recipients.valid.length },
  });
  back(brandId, "#email", { notice: "Copy platform email saved." });
}

/** A brand's own email is removed and it uses the organization default again; for the default, the built-in wording. */
export async function resetCopyEmailAction(formData: FormData) {
  await assertAgentMay("delete", "copy-tools");
  const { viewer, brandId } = await viewerFor(formData, "email");
  const db = tenantDb(viewer.organizationId);
  const existing = await db.calendarEmailTemplate.findFirst({ where: { brandId, kind: PLATFORM_EMAIL_KIND }, select: { id: true } });
  if (existing) {
    if (brandId) await db.calendarEmailTemplate.deleteMany({ where: { id: existing.id } });
    else await db.calendarEmailTemplate.updateMany({ where: { id: existing.id }, data: { subject: "", body: "", updatedById: viewer.actorId } });
    await appendOrgAudit(viewer.organizationId, {
      actorId: viewer.actorId,
      action: "copy_platform.email_settings",
      targetType: "calendar_email_template",
      targetId: existing.id,
      metadata: { reset: true, list: brandId ? "brand" : "organization_default" },
    });
  }
  back(brandId, "#email", { notice: brandId ? "This brand uses the organization's copy platform email again." : "The email is back to the built-in wording. Recipients are kept." });
}
