"use server";

import { assertAgentMay } from "@/lib/auth";
import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { isCubEmailKind, parseEmails, TEMPLATES } from "../../../../../modules/editorial/emails";
import { cleanOption, isOptionField, moveOption } from "../../../../../modules/editorial/options";
import { isTrashKind } from "../../../../../modules/editorial/trash";
import { CUB_COLLECTOR_ENABLED } from "../../../../../modules/editorial/features";
import { calendarAction, field, UUID, withMessage } from "./context";
import { loadOptions } from "./options";
import { restoreRecord } from "./records";
import { marketConfigured, refreshTickerPrices, showsTickers } from "./tickers";
import { purgeFromTrash, trashSeries } from "./trash";
import { calendarSetupHref } from "./setup-sections";


// ── Email templates ─────────────────────────────────────────────────────────

export async function saveTemplateAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", calendarSetupHref("emails"));
  if (!CUB_COLLECTOR_ENABLED) redirect(calendarSetupHref("emails"));
  const kind = field(formData, "kind", 40);
  if (!isCubEmailKind(kind)) redirect(calendarSetupHref("emails"));
  const back = calendarSetupHref("emails", kind);
  const subject = field(formData, "subject", 250);
  const body = String(formData.get("body") ?? "").slice(0, 10_000);
  if (!subject || !body.trim()) redirect(withMessage(back, "error", "A template needs a subject and a body."));
  const recipients = TEMPLATES[kind].hasRecipientGroup ? parseEmails(field(formData, "recipients", 5000)) : { valid: [], invalid: [] };
  if (recipients.invalid.length) redirect(withMessage(back, "error", `These do not look like email addresses: ${recipients.invalid.slice(0, 5).join(", ")}.`));
  const enabled = formData.get("enabled") === "1";
  const db = tenantDb(ctx.resolved.id);
  const existing = await db.calendarEmailTemplate.findFirst({ where: { brandId: ctx.brand.id, kind } });
  const data = { subject, body, recipients: recipients.valid, enabled, updatedById: ctx.actorId };
  if (existing) await db.calendarEmailTemplate.updateMany({ where: { id: existing.id }, data });
  else await db.calendarEmailTemplate.create({ data: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, kind, ...data } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.email_template.saved", targetType: "calendar_email_template", targetId: kind, metadata: { enabled, recipients: recipients.valid.length } });
  redirect(withMessage(back, "notice", `${TEMPLATES[kind].label} saved.`));
}

export async function resetTemplateAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", calendarSetupHref("emails"));
  if (!CUB_COLLECTOR_ENABLED) redirect(calendarSetupHref("emails"));
  const kind = field(formData, "kind", 40);
  if (!isCubEmailKind(kind)) redirect(calendarSetupHref("emails"));
  const db = tenantDb(ctx.resolved.id);
  const existing = await db.calendarEmailTemplate.findFirst({ where: { brandId: ctx.brand.id, kind } });
  // Keep the reviewer group; only the wording goes back to the default.
  if (existing) await db.calendarEmailTemplate.updateMany({ where: { id: existing.id }, data: { subject: TEMPLATES[kind].subject, body: TEMPLATES[kind].body, enabled: true, updatedById: ctx.actorId } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.email_template.reset", targetType: "calendar_email_template", targetId: kind });
  redirect(withMessage(calendarSetupHref("emails", kind), "notice", "Back to the default wording."));
}

// ── Field options ───────────────────────────────────────────────────────────

/** Write a field's whole list in order (the first edit copies the defaults in). */
async function writeOptions(organizationId: string, brandId: string, fieldKey: string, values: string[]) {
  const db = tenantDb(organizationId);
  await db.calendarFieldOption.deleteMany({ where: { brandId, field: fieldKey } });
  for (const [i, value] of values.entries()) await db.calendarFieldOption.create({ data: { organizationId, brandId, field: fieldKey, value, sortOrder: i } });
}

export async function optionAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", calendarSetupHref("options"));
  const fieldKey = field(formData, "field", 40);
  if (!isOptionField(fieldKey)) redirect(calendarSetupHref("options"));
  const back = calendarSetupHref("options", fieldKey);
  const op = field(formData, "op", 10);
  const value = cleanOption(field(formData, "value", 80));
  const current = (await loadOptions(ctx.resolved.id, ctx.brand.id))[fieldKey];
  let next = current;
  let message = "Saved.";
  if (op === "add") {
    if (!value) redirect(withMessage(back, "error", "Type the new option."));
    if (current.includes(value)) redirect(withMessage(back, "error", `${value} is already in the list.`));
    if (current.length >= 60) redirect(withMessage(back, "error", "A list holds up to 60 options."));
    next = [...current, value];
    message = `${value} added.`;
  } else if (op === "remove") {
    if (current.length <= 1) redirect(withMessage(back, "error", "Keep at least one option."));
    next = current.filter((v) => v !== value);
    message = `${value} removed. Records that use it keep it.`;
  } else if (op === "up" || op === "down") {
    next = moveOption(current, value, op === "up" ? -1 : 1);
  } else if (op === "rename") {
    const to = cleanOption(field(formData, "to", 80));
    if (!to || current.includes(to)) redirect(withMessage(back, "error", to ? `${to} is already in the list.` : "Type the new name."));
    next = current.map((v) => (v === value ? to : v));
    message = `${value} renamed to ${to}. Existing records keep the old value until edited.`;
  } else if (op === "reset") {
    await tenantDb(ctx.resolved.id).calendarFieldOption.deleteMany({ where: { brandId: ctx.brand.id, field: fieldKey } });
    await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.options.reset", targetType: "calendar_field_option", targetId: fieldKey });
    redirect(withMessage(back, "notice", "Back to the built-in list."));
  } else redirect(back);
  await writeOptions(ctx.resolved.id, ctx.brand.id, fieldKey, next);
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.options.updated", targetType: "calendar_field_option", targetId: fieldKey, metadata: { op, count: next.length } });
  redirect(withMessage(back, "notice", message));
}

// ── Trash ───────────────────────────────────────────────────────────────────

export async function trashSeriesAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write");
  const seriesId = field(formData, "seriesId", 40);
  if (!UUID.test(seriesId)) redirect("/editorial");
  const count = await trashSeries(ctx.resolved.id, ctx.brand.id, seriesId);
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.series.trashed", targetType: "calendar_series", targetId: seriesId, metadata: { occurrences: count } });
  redirect(withMessage("/editorial", "notice", `The series and ${count} occurrences went to the trash. Restore them from Settings → Calendar → Trash.`));
}

export async function restoreAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", calendarSetupHref("trash"));
  const kind = field(formData, "kind", 10);
  const id = field(formData, "id", 40);
  const back = calendarSetupHref("trash");
  if (!isTrashKind(kind) || !UUID.test(id)) redirect(back);
  const result = await restoreRecord({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId }, kind, id);
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const target = kind === "issue" ? `/editorial/issues/${id}` : kind === "event" ? `/editorial/events/${id}` : result.events[0] ? `/editorial/events/${result.events[0]}` : back;
  redirect(withMessage(target, "notice", kind === "series" ? `Series restored with ${result.events.length} occurrences.` : "Restored."));
}

export async function purgeAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", calendarSetupHref("trash"));
  const kind = field(formData, "kind", 10);
  const id = field(formData, "id", 40);
  const back = calendarSetupHref("trash");
  if (!isTrashKind(kind) || !UUID.test(id) || formData.get("confirm") !== "1") redirect(withMessage(back, "error", "Tick the box to confirm."));
  const count = await purgeFromTrash(ctx.resolved.id, ctx.brand.id, kind, id);
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: `calendar.${kind}.purged`, targetType: `calendar_${kind}`, targetId: id, metadata: { count } });
  redirect(withMessage(back, "notice", count ? "Deleted for good." : "Nothing to delete."));
}

// ── Tickers ─────────────────────────────────────────────────────────────────

export async function refreshTickersAction() {
  const ctx = await calendarAction("editorial.write", "/editorial/tickers");
  if (!showsTickers(ctx.brand)) redirect("/editorial");
  if (!marketConfigured()) redirect(withMessage("/editorial/tickers", "error", "Market data is not connected yet."));
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.tickers.refreshed", targetType: "calendar_ticker_price", targetId: ctx.brand.id });
  after(() => refreshTickerPrices(ctx.resolved.id, ctx.brand.id).then(() => undefined));
  redirect(withMessage("/editorial/tickers", "notice", "Refreshing prices. Reload in a minute."));
}

