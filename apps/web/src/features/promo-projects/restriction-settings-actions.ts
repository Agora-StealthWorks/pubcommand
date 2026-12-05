"use server";

import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { assertAgentMay } from "@/lib/auth";
import { cleanRestrictionName, findByName, liveRestrictions, MAX_RESTRICTIONS, moveRestriction } from "../../../../../modules/editorial/restrictions";
import { loadRestrictions } from "../calendar/restrictions";
import { calendarSettingsContext, settingsBrand } from "./settings-context";
import { back } from "./settings-redirect";

const HASH = "#restrictions";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(formData: FormData, key: string, max = 100): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/**
 * Settings → Calendar → Content restrictions: add, rename, remove (soft delete: items keep it), bring back, and move
 * up or down, for one brand. Same people as the rest of Calendar settings (canCalendarSettings).
 */
export async function restrictionAction(formData: FormData) {
  const op = text(formData, "op", 10);
  if (op === "remove") await assertAgentMay("delete", "editorial");
  const viewer = await calendarSettingsContext();
  if (!viewer) back(null, HASH, { error: "Only an admin can change Calendar settings." });
  const { brandId } = settingsBrand(viewer, text(formData, "brand", 40));
  const at = { at: "restrictions" };
  if (!viewer.canStages) back(brandId, HASH, { error: "Only an admin can change the content restrictions." }, at);
  if (!brandId) back(brandId, HASH, { error: "Pick a brand first: each brand has its own list." }, at);
  const organizationId = viewer.organizationId;
  const db = tenantDb(organizationId);
  const list = await loadRestrictions(organizationId, brandId);
  const live = liveRestrictions(list);
  const id = text(formData, "id", 40).toLowerCase();
  const entry = UUID.test(id) ? list.find((r) => r.id === id) : undefined;
  const audit = (action: string, targetId: string, metadata: Record<string, unknown>) =>
    appendOrgAudit(organizationId, { actorId: viewer.actorId, action: `calendar.restriction.${action}`, targetType: "calendar_content_restriction", targetId, metadata: { brandId, ...metadata } });

  if (op === "add") {
    const name = cleanRestrictionName(formData.get("name"));
    if (!name) back(brandId, HASH, { error: "Type the new content restriction." }, at);
    const same = findByName(list, name);
    if (same && !same.deletedAt) back(brandId, HASH, { error: `${same.name} is already in the list.` }, at);
    if (live.length >= MAX_RESTRICTIONS) back(brandId, HASH, { error: `A list holds up to ${MAX_RESTRICTIONS} content restrictions.` }, at);
    const sortOrder = (live.at(-1)?.sortOrder ?? -1) + 1;
    if (same) {
      // Adding a removed name brings that entry back (the items that kept it stay linked to the same record).
      await db.calendarContentRestriction.updateMany({ where: { id: same.id }, data: { deletedAt: null, name, sortOrder } });
      await audit("restored", same.id, { name });
      back(brandId, HASH, { notice: `${name} is back in the list.` }, at);
    }
    const created = await db.calendarContentRestriction.create({ data: { organizationId, brandId, name, sortOrder }, select: { id: true } });
    await audit("created", created.id, { name });
    back(brandId, HASH, { notice: `${name} added.` }, at);
  }

  if (!entry) back(brandId, HASH, { error: "That content restriction is no longer in the list." }, at);

  if (op === "rename") {
    const name = cleanRestrictionName(formData.get("name"));
    if (!name) back(brandId, HASH, { error: "Type the new name." }, at);
    const same = findByName(list, name);
    if (same && same.id !== entry.id) back(brandId, HASH, { error: same.deletedAt ? `${same.name} was removed. Add it again to bring it back.` : `${same.name} is already in the list.` }, at);
    if (name === entry.name) back(brandId, HASH, {}, at);
    await db.calendarContentRestriction.updateMany({ where: { id: entry.id }, data: { name } });
    await audit("renamed", entry.id, { name, previousName: entry.name });
    back(brandId, HASH, { notice: `${entry.name} renamed to ${name}. Items that have it show the new name.` }, at);
  }

  if (op === "remove") {
    if (entry.deletedAt) back(brandId, HASH, {}, at);
    await db.calendarContentRestriction.updateMany({ where: { id: entry.id }, data: { deletedAt: new Date() } });
    await audit("removed", entry.id, { name: entry.name });
    back(brandId, HASH, { notice: `${entry.name} removed. Items that have it keep it.` }, at);
  }

  if (op === "restore") {
    if (!entry.deletedAt) back(brandId, HASH, {}, at);
    if (live.length >= MAX_RESTRICTIONS) back(brandId, HASH, { error: `A list holds up to ${MAX_RESTRICTIONS} content restrictions.` }, at);
    await db.calendarContentRestriction.updateMany({ where: { id: entry.id }, data: { deletedAt: null, sortOrder: (live.at(-1)?.sortOrder ?? -1) + 1 } });
    await audit("restored", entry.id, { name: entry.name });
    back(brandId, HASH, { notice: `${entry.name} is back in the list.` }, at);
  }

  if (op === "up" || op === "down") {
    const order = moveRestriction(
      live.map((r) => r.id),
      entry.id,
      op === "up" ? -1 : 1,
    );
    await withOrgContext(rawPrisma(), organizationId, async (tx) => {
      for (const [i, rid] of order.entries()) await tx.calendarContentRestriction.updateMany({ where: { id: rid, brandId }, data: { sortOrder: i } });
    });
    await audit("reordered", entry.id, { name: entry.name, direction: op });
    back(brandId, HASH, {}, at);
  }

  back(brandId, HASH, {}, at);
}
