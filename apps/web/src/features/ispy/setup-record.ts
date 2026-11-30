import { appendPlatformAudit } from "@pubcommand/db";
import { canonListName } from "../../../../../modules/ispy/index";
import { savePublicationRecord } from "../pubsetup/records";
import { ispyDb } from "./db";
import { syncListsToAssignments } from "./merge";
import { ensurePublisherForOrg, placeListUnder } from "./structure";

/** A short code from a name: "Tim Sykes Daily" → "TSD" (letters and digits only). */
export function codeFor(name: string): string {
  const words = canonListName(name).split(" ").filter(Boolean);
  const initials = words.map((w) => w[0]!).join("").toUpperCase();
  const code = (initials.length >= 2 ? initials : canonListName(name).replace(/\s+/g, "").toUpperCase()).replace(/[^A-Z0-9]/g, "");
  return (code || "PUB").slice(0, 12);
}

/**
 * Staff: add an iSpy publication to Publication Setup as a free publication of the brand picked
 * (Grey Swan Daily → Grey Swan Fraternity), and link it: it then carries that brand, sits under
 * that organization's publisher, its lists take the new code, and its Wiki page shows its mail.
 */
export async function addPublicationToSetup(publicationId: string, brandId: string, actorId: string): Promise<{ ok: true; code: string; brandName: string } | { error: string }> {
  const found = await ispyDb(async (tx) => ({
    pub: await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { name: true, deletedAt: true, linkedCalendarPublicationId: true } }),
    brand: await tx.brand.findUnique({ where: { id: brandId }, select: { id: true, name: true, organizationId: true } }),
  }));
  if (!found.pub || found.pub.deletedAt) return { error: "That publication no longer exists." };
  if (!found.brand) return { error: "That brand no longer exists." };
  if (found.pub.linkedCalendarPublicationId) {
    const current = await ispyDb((tx) => tx.calendarPublication.findUnique({ where: { id: found.pub!.linkedCalendarPublicationId! }, select: { brandId: true, code: true, deletedAt: true } }));
    if (current && !current.deletedAt && current.brandId === brandId) return { error: `It is already in ${found.brand.name}'s Publication Setup (${current.code}).` };
  }
  const scope = { organizationId: found.brand.organizationId, brandId, actorId };
  const base = codeFor(found.pub.name);
  let saved: Awaited<ReturnType<typeof savePublicationRecord>> | null = null;
  let code = base;
  for (let n = 1; n <= 20; n += 1) {
    code = n === 1 ? base : `${base.slice(0, 10)}${n}`;
    const form = new FormData();
    form.set("name", found.pub.name.slice(0, 120));
    form.set("code", code);
    form.set("status", "active");
    form.set("tier", "Free");
    form.set("color", "#7f77dd");
    saved = await savePublicationRecord(scope, form, null);
    if (saved.ok || !/already used/.test(saved.error)) break;
  }
  if (!saved || !saved.ok) return { error: saved && !saved.ok ? saved.error : "Could not add it to Publication Setup." };
  const recordId = saved.id;
  // Link it now, before set-up's follow-up runs, so iSpy does not add a second publication.
  await ispyDb(async (tx) => {
    const publisherId = await ensurePublisherForOrg(tx, found.brand!.organizationId);
    await tx.ispyPublication.update({ where: { id: publicationId }, data: { linkedCalendarPublicationId: recordId, linkedBrandId: brandId, linkedOrganizationId: found.brand!.organizationId, ...(publisherId ? { publisherId } : {}) } });
    for (const l of await tx.ispyList.findMany({ where: { publicationId, deletedAt: null }, select: { id: true } })) await placeListUnder(tx, l.id, publicationId);
    if (publisherId) {
      await tx.ispyInbox.updateMany({ where: { publicationId }, data: { publisherId } });
      await tx.ispyEmail.updateMany({ where: { publicationId }, data: { publisherId } });
      await tx.ispyRoutingRule.updateMany({ where: { publicationId }, data: { publisherId } });
    }
  }, { timeout: 120_000 });
  await appendPlatformAudit({ actorId, action: "ispy.publication.added_to_setup", targetType: "ispy_publication", targetId: publicationId, metadata: { calendarPublicationId: recordId, code } });
  await syncListsToAssignments().catch(() => undefined);
  return { ok: true, code, brandName: found.brand.name };
}
