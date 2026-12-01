"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireIspyStaff } from "../ispy/console-auth";
import { uuidOrNull } from "../ispy/console-form";
import { syncRegistryNotes } from "../ispy/registry-note";
import { scheduleRecordNotes } from "./brain-notes";
import { linkOrganizationToPublisher, unlinkOrganizationPublisher } from "./link";

/**
 * Console → Organizations → an organization → Publisher: link it to a registry publisher (or a new one), or unlink.
 * Needs platform.ispy.manage (it edits the Publications registry) and platform.orgs.manage. Audited in link.ts.
 */

function orgPage(organizationId: string, flash: { error?: string; notice?: string }): never {
  const qs = new URLSearchParams(flash.error ? { error: flash.error } : flash.notice ? { notice: flash.notice } : {});
  redirect(`/orgs/${organizationId}?${qs.toString()}#publisher`);
}

async function staffWhoMayLink() {
  const staff = await requireIspyStaff();
  if (!platformCan(staff.role as Parameters<typeof platformCan>[0], PLATFORM_PERMISSIONS.manageOrgs)) redirect("/?error=You do not have permission to manage organizations.");
  return staff;
}

export async function linkOrganizationPublisherAction(formData: FormData) {
  const staff = await staffWhoMayLink();
  const organizationId = uuidOrNull(formData.get("organizationId"));
  if (!organizationId) redirect("/orgs");
  const raw = String(formData.get("publisherId") ?? "");
  const publisherId = raw === "new" ? "new" : uuidOrNull(raw);
  if (!publisherId) orgPage(organizationId, { error: "Pick a publisher, or “Create a new publisher with this organization’s name”." });
  const result = await linkOrganizationToPublisher({ organizationId, publisherId, actorId: staff.userId });
  if (!result.ok) orgPage(organizationId, { error: result.error });
  scheduleRecordNotes("ispy_publisher", result.publisherId);
  for (const id of result.unlinked) scheduleRecordNotes("ispy_publisher", id);
  after(() => syncRegistryNotes().then(() => undefined, (error: unknown) => console.error("[publications] registry note failed", error)));
  const p = result.publications;
  orgPage(organizationId, {
    notice: `Linked to ${result.publisherName}${result.createdPublisher ? " (new publisher)" : ""}. ${result.brands} brand${result.brands === 1 ? "" : "s"} and ${p.created + p.linked} Publication Setup record${p.created + p.linked === 1 ? "" : "s"} are in Publications (${p.created} new${p.moved ? `, ${p.moved} moved here` : ""}).`,
  });
}

export async function unlinkOrganizationPublisherAction(formData: FormData) {
  const staff = await staffWhoMayLink();
  const organizationId = uuidOrNull(formData.get("organizationId"));
  if (!organizationId) redirect("/orgs");
  const { unlinked } = await unlinkOrganizationPublisher({ organizationId, actorId: staff.userId });
  for (const id of unlinked) scheduleRecordNotes("ispy_publisher", id);
  orgPage(organizationId, { notice: unlinked.length ? "Unlinked from its publisher. Its publications stay in Publications." : "It was not linked to a publisher." });
}
