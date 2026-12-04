"use server";

import { redirect } from "next/navigation";
import { savePublicationSchedule } from "../pubsetup/schedule";
import { calendarSettingsContext, settingsBrand } from "./settings-context";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(brandId: string | null, message: { error?: string; notice?: string }, edit?: string): never {
  const params = new URLSearchParams({ brand: brandId ?? "default" });
  if (edit) params.set("edit", edit);
  if (message.error) params.set("error", message.error);
  if (message.notice) params.set("notice", message.notice);
  redirect(`/settings/calendar?${params.toString()}#schedules`);
}

/**
 * Settings → Calendar → Publishing schedules → Save schedule. Same rule as the rest of the page (settings.manage or
 * editorial.settings); the publication must belong to the brand picked. The save itself (and its audit entry) is
 * savePublicationSchedule, the one used by Publication Setup, so both pages change the same record.
 */
export async function saveScheduleFromSettingsAction(formData: FormData) {
  const viewer = await calendarSettingsContext();
  if (!viewer) redirect("/settings");
  const { brandId } = settingsBrand(viewer, String(formData.get("brand") ?? ""));
  const publicationId = String(formData.get("publicationId") ?? "");
  if (!viewer.canStages) back(brandId, { error: "Only an admin can change publishing schedules." });
  if (!brandId) back(null, { error: "Pick a brand first: schedules belong to its publications." });
  if (!UUID.test(publicationId)) back(brandId, { error: "That publication no longer exists." });
  const result = await savePublicationSchedule({ organizationId: viewer.organizationId, brandId, actorId: viewer.actorId }, publicationId, formData);
  if (!result.ok) back(brandId, { error: result.error }, result.error === "That publication no longer exists." ? undefined : publicationId);
  back(brandId, { notice: `Publishing schedule saved: ${result.summary}.` });
}
