"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireIspyStaff } from "../ispy/console-auth";
import { moveKey } from "./core";
import { regradePromosOfType, reteachPublicationsOfType } from "./regrade";
import { archivePublicationType, createPublicationType, loadPublicationTypes, reorderPublicationTypes, restorePublicationType, updatePublicationType } from "./store";

/**
 * Console → Admin Settings → Publication types. Platform staff with the Publications permission (platform.ispy.manage),
 * re-checked on every action. Every change is audited in store.ts (targetType "publication_type").
 */

const PAGE = "/publication-types";

function go(flash: { error?: string; notice?: string }): never {
  const search = new URLSearchParams(Object.entries(flash).filter(([, v]) => v) as [string, string][]).toString();
  redirect(search ? `${PAGE}?${search}` : PAGE);
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

export async function createPublicationTypeAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await createPublicationType({ label: text(formData, "label"), modelGroup: text(formData, "modelGroup") }, staff.userId);
  if (!result.ok) go({ error: result.error });
  revalidatePath(PAGE);
  go({ notice: `${text(formData, "label")} added.` });
}

export async function updatePublicationTypeAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const key = text(formData, "key");
  const result = await updatePublicationType(key, { label: text(formData, "label"), ...(formData.has("modelGroup") ? { modelGroup: text(formData, "modelGroup") } : {}) }, staff.userId);
  if (!result.ok) go({ error: result.error });
  // A new grading re-grades the promos of its publications; a new name re-teaches their Brain notes.
  const regraded = result.regraded ? await regradePromosOfType(key, staff.userId) : 0;
  if (result.renamed || result.regraded) await reteachPublicationsOfType(key, { renamed: result.renamed });
  revalidatePath(PAGE);
  go({ notice: `${text(formData, "label")} saved.${result.regraded ? ` ${regraded} promo${regraded === 1 ? "" : "s"} re-graded.` : ""}` });
}

export async function movePublicationTypeAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const direction = text(formData, "direction") === "up" ? -1 : 1;
  const order = moveKey(await loadPublicationTypes({ fresh: true }), text(formData, "key"), direction);
  const result = await reorderPublicationTypes(order, staff.userId);
  if (!result.ok) go({ error: result.error });
  revalidatePath(PAGE);
  go({});
}

export async function archivePublicationTypeAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await archivePublicationType(text(formData, "key"), staff.userId);
  if (!result.ok) go({ error: result.error });
  revalidatePath(PAGE);
  const inUse = result.inUse ?? 0;
  go({ notice: inUse ? `Archived. ${inUse} publication${inUse === 1 ? "" : "s"} keep this type until someone changes it; it is no longer offered for others.` : "Archived." });
}

export async function restorePublicationTypeAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await restorePublicationType(text(formData, "key"), staff.userId);
  if (!result.ok) go({ error: result.error });
  revalidatePath(PAGE);
  go({ notice: "Restored." });
}
