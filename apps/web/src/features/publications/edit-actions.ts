"use server";

import { redirect } from "next/navigation";
import { requireIspyStaff } from "../ispy/console-auth";
import { uuidOrNull } from "../ispy/console-form";
import { scheduleRecordNotes } from "./brain-notes";
import { editBrand, editGuru, editGuruBio, editPublicationIdentity, editPublicationSetup, editPublisher, type EditResult } from "./edit";
import { recordPath } from "./urls";

/** Profile edits (console → Publications → a record). platform.ispy.manage; the edits and their audits are in edit.ts. */

function values(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  return out;
}

function done(path: string, result: EditResult): never {
  const qs = new URLSearchParams(result.ok ? { notice: result.notice } : { error: result.error });
  redirect(`${path}?${qs.toString()}`);
}

async function run(formData: FormData, target: string, path: (id: string) => string, edit: (actorId: string, id: string, v: Record<string, string>) => Promise<EditResult>) {
  const staff = await requireIspyStaff();
  const id = uuidOrNull(formData.get("id"));
  if (!id) redirect("/publications");
  const result = await edit(staff.userId, id, values(formData));
  if (result.ok) scheduleRecordNotes(target, id);
  done(path(id), result);
}

export async function editPublisherAction(formData: FormData) {
  await run(formData, "ispy_publisher", recordPath.publisher, editPublisher);
}

export async function editBrandAction(formData: FormData) {
  await run(formData, "ispy_brand", recordPath.brand, editBrand);
}

export async function editPublicationAction(formData: FormData) {
  await run(formData, "ispy_publication", recordPath.publication, editPublicationIdentity);
}

export async function editPublicationSetupAction(formData: FormData) {
  await run(formData, "ispy_publication", recordPath.publication, editPublicationSetup);
}

export async function editGuruAction(formData: FormData) {
  await run(formData, "ispy_guru", recordPath.guru, editGuru);
}

export async function editGuruBioAction(formData: FormData) {
  const editorId = uuidOrNull(formData.get("editorId"));
  await run(formData, "ispy_guru", recordPath.guru, (actorId, id, v) => (editorId ? editGuruBio(actorId, id, editorId, v) : Promise.resolve({ ok: false, error: "Pick the editor." })));
}
