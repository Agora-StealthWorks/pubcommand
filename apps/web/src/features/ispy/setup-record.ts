import { appendPlatformAudit } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { savePublicationRecord } from "../pubsetup/records";
import { ispyDb } from "./db";
import { syncListsToAssignments } from "./merge";

/** A short code from a name: "Tim Sykes Daily" → "TSD" (letters and digits only). */
export function codeFor(name: string): string {
  const words = canonListName(name).split(" ").filter(Boolean);
  const initials = words.map((w) => w[0]!).join("").toUpperCase();
  const code = (initials.length >= 2 ? initials : canonListName(name).replace(/\s+/g, "").toUpperCase()).replace(/[^A-Z0-9]/g, "");
  return (code || "LIST").slice(0, 12);
}

/**
 * Staff: add an iSpy list to Publication Setup as a free publication of the brand linked to
 * the list's publication (or publisher), and link the list to it. Its Wiki page then shows
 * the list's emails and inbox, and the list is set up in the brand's list assignments. A list
 * already linked to a record of that brand is left as it is.
 */
export async function addListToPublicationSetup(listId: string, actorId: string): Promise<{ ok: true; code: string; brandName: string } | { error: string }> {
  const found = await ispyDb(async (tx) => {
    const list = await tx.ispyList.findUnique({ where: { id: listId }, select: { name: true, deletedAt: true, linkedCalendarPublicationId: true, publication: { select: { linkedBrandId: true } }, publisher: { select: { linkedBrandId: true } } } });
    if (!list || list.deletedAt) return null;
    const brandId = list.publication?.linkedBrandId ?? list.publisher.linkedBrandId;
    const brand = brandId ? await tx.brand.findUnique({ where: { id: brandId }, select: { id: true, name: true, organizationId: true } }) : null;
    const current = list.linkedCalendarPublicationId ? await tx.calendarPublication.findUnique({ where: { id: list.linkedCalendarPublicationId }, select: { brandId: true, code: true, deletedAt: true } }) : null;
    return { list, brand, current };
  });
  if (!found) return { error: "That list no longer exists." };
  if (!found.brand) return { error: "Link its publication (or publisher) to a brand first." };
  if (found.current && !found.current.deletedAt && found.current.brandId === found.brand.id) return { error: `It is already in ${found.brand.name}'s Publication Setup (${found.current.code}).` };

  const scope = { organizationId: found.brand.organizationId, brandId: found.brand.id, actorId };
  const base = codeFor(found.list.name);
  let saved: Awaited<ReturnType<typeof savePublicationRecord>> | null = null;
  let code = base;
  for (let n = 1; n <= 20; n += 1) {
    code = n === 1 ? base : `${base.slice(0, 10)}${n}`;
    const form = new FormData();
    form.set("name", found.list.name.slice(0, 120));
    form.set("code", code);
    form.set("status", "active");
    form.set("tier", "Free");
    form.set("color", "#7f77dd");
    saved = await savePublicationRecord(scope, form, null);
    if (saved.ok || !/already used/.test(saved.error)) break;
  }
  if (!saved || !saved.ok) return { error: saved && !saved.ok ? saved.error : "Could not add it to Publication Setup." };
  const recordId = saved.id;
  // Link the list now, before set-up's follow-up runs: the list stands for this record, so
  // iSpy does not add a separate publication for it.
  await ispyDb((tx) => tx.ispyList.update({ where: { id: listId }, data: { linkedCalendarPublicationId: recordId, editorialPubCode: code } }));
  await appendPlatformAudit({ actorId, action: "ispy.list.added_to_setup", targetType: "ispy_list", targetId: listId, metadata: { calendarPublicationId: recordId, code } });
  await syncListsToAssignments().catch(() => undefined);
  return { ok: true, code, brandName: found.brand.name };
}
