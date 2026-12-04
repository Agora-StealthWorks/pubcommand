"use server";

import { redirect } from "next/navigation";
import { savePublicationSchedule } from "../pubsetup/schedule";
import { calendarSettingsContext, settingsBrand } from "./settings-context";
import { back } from "./settings-redirect";

/**
 * Settings → Calendar → Publishing schedules → Save schedule. Same rule as the rest of the page (settings.manage or
 * editorial.settings); the publication must belong to the brand picked (savePublicationSchedule finds it in that
 * brand only). The save itself (and its audit entry) is savePublicationSchedule, the one used by Publication Setup,
 * so both pages change the same record. Messages land where the person is: `at` names the row (or the section), and
 * the page shows the message there instead of at the top.
 */
export async function saveScheduleFromSettingsAction(formData: FormData) {
  const viewer = await calendarSettingsContext();
  if (!viewer) redirect("/settings");
  const { brandId } = settingsBrand(viewer, String(formData.get("brand") ?? ""));
  const section = { at: "schedules" };
  if (!viewer.canStages) back(brandId, "#schedules", { error: "Only an admin can change publishing schedules." }, section);
  if (!brandId) back(null, "#schedules", { error: "Pick a brand first: schedules belong to its publications." }, section);
  const publicationId = String(formData.get("publicationId") ?? "").slice(0, 40);
  const result = await savePublicationSchedule({ organizationId: viewer.organizationId, brandId, actorId: viewer.actorId }, publicationId, formData);
  if (!result.ok) {
    if (result.notFound) back(brandId, "#schedules", { error: result.error }, section);
    // The editor reopens on the part (Issue, Update or Livestream) that was being edited.
    const category = String(formData.get("category") ?? "issue").replace(/[^a-z]/g, "").slice(0, 12) || "issue";
    back(brandId, `#sched-${publicationId}`, { error: result.error }, { edit: publicationId, at: publicationId, cat: category });
  }
  back(brandId, `#sched-${publicationId}`, { notice: `Publishing schedule saved: ${result.summary}.` }, { at: publicationId });
}
