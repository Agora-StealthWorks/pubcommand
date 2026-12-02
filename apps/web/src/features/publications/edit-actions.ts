"use server";

import { redirect } from "next/navigation";
import { requireIspyStaff } from "../ispy/console-auth";
import { uuidOrNull } from "../ispy/console-form";
import { scheduleRecordNotes } from "./brain-notes";
import { confirmGuruPublisher, editBrand, editGuru, editGuruBio, editPublicationIdentity, editPublicationSetup, editPublisher, setGuruPublicationRole, type EditResult } from "./edit";
import { foldEmptyBrand, moveBrandNotice, moveBrandPublications } from "./move-brand";
import { currentBrandId } from "./one-brand";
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
  const staff = await requireIspyStaff();
  const id = uuidOrNull(formData.get("id"));
  if (!id) redirect("/publications");
  const result = await editBrand(staff.userId, id, values(formData));
  // Linking may have given it its organization brand's id (one brand record): notes and the page use the id now.
  const now = (await currentBrandId(id)) ?? id;
  if (result.ok) scheduleRecordNotes("ispy_brand", now);
  done(recordPath.brand(now), result);
}

/** "Move publications to another brand" on a brand's page (move-brand.ts). */
export async function moveBrandPublicationsAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const id = uuidOrNull(formData.get("id"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!id) redirect("/publications");
  if (!intoId) done(recordPath.brand(id), { ok: false, error: "Pick the brand to move them to." });
  const result = await moveBrandPublications(id, intoId, staff.userId);
  if (!result.ok) done(recordPath.brand(id), result);
  // "Then fold it in" (ticked by default): when nothing was left behind, the emptied brand is removed and its name kept
  // as an alias of the new brand; land on the new brand's page.
  if (formData.get("fold") && !result.skipped.length) {
    const folded = await foldEmptyBrand(id, intoId, staff.userId);
    if (folded.ok) done(recordPath.brand(intoId), { ok: true, notice: `${moveBrandNotice(result)} ${foldNotice(folded)}` });
    done(recordPath.brand(id), { ok: true, notice: `${moveBrandNotice(result)} Not folded in: ${folded.error}` });
  }
  const notFolded = formData.get("fold") && result.skipped.length ? " Not folded in: some publications are still here." : "";
  done(recordPath.brand(id), { ok: true, notice: `${moveBrandNotice(result)}${notFolded}` });
}

function foldNotice(r: { into: string; aliasesAdded: string[] }): string {
  return `The old brand was removed${r.aliasesAdded.length ? ` and ${r.into} is now also called ${r.aliasesAdded.join(", ")}` : ""}, so Reporting, promos and the Brain show ${r.into}.`;
}

/** "Fold into …" on an empty brand's page (move-brand.ts foldEmptyBrand). */
export async function foldBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const id = uuidOrNull(formData.get("id"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!id) redirect("/publications");
  if (!intoId) done(recordPath.brand(id), { ok: false, error: "Pick the brand to fold it into." });
  const result = await foldEmptyBrand(id, intoId, staff.userId);
  if (!result.ok) done(recordPath.brand(id), result);
  done(recordPath.brand(intoId), { ok: true, notice: foldNotice(result) });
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

/** Editor ↔ Contributor on a guru ↔ publication link; back to the guru's or the publication's profile (`back`). */
export async function setGuruRoleAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const guruId = uuidOrNull(formData.get("guruId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  if (!guruId || !publicationId) redirect("/publications/gurus");
  const result = await setGuruPublicationRole(staff.userId, guruId, publicationId, String(formData.get("role") ?? ""));
  if (result.ok) {
    scheduleRecordNotes("ispy_guru", guruId);
    scheduleRecordNotes("ispy_publication", publicationId);
  }
  done(formData.get("back") === "publication" ? recordPath.publication(publicationId) : recordPath.guru(guruId), result);
}

export async function confirmGuruPublisherAction(formData: FormData) {
  await run(formData, "ispy_guru", recordPath.guru, (actorId, id) => confirmGuruPublisher(actorId, id));
}

export async function editGuruBioAction(formData: FormData) {
  const editorId = uuidOrNull(formData.get("editorId"));
  await run(formData, "ispy_guru", recordPath.guru, (actorId, id, v) => (editorId ? editGuruBio(actorId, id, editorId, v) : Promise.resolve({ ok: false, error: "Pick the editor." })));
}
