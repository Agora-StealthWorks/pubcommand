"use server";

/**
 * Console → ChartBuilder templates: app-wide templates every organization gets. Staff who can manage apps
 * (platform.modules.manage). Each change is written to the platform template and to every organization's copy
 * in one transaction, and logged with appendPlatformAudit.
 */
import { appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { normalizeData, normalizeSpec, styleOf } from "../../../../../modules/charts/spec";
import { loadSeries, searchSymbols, todayIso, type SeriesResult } from "./market";
import { chartTemplateStaff } from "./platform-auth";
import { cleanCategory, getPlatformTemplate, syncCopies } from "./platform-templates";
import { recheckStarterTemplates } from "./server";

const BACK = "/chart-templates";

function field(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/** Bars for the template editor's preview. */
export async function platformFetchSeriesAction(data: unknown): Promise<SeriesResult> {
  if (!(await chartTemplateStaff())) return { ok: false, error: "You need permission to manage apps.", code: "forbidden" };
  return loadSeries(normalizeData(data, todayIso()));
}

export async function platformSearchTickersAction(query: string) {
  if (!(await chartTemplateStaff())) return [];
  return searchSymbols(String(query ?? "").slice(0, 40));
}

/** Images belong to one organization, so app-wide templates carry none. */
function lookOf(spec: unknown) {
  const style = styleOf(normalizeSpec(spec, todayIso()));
  return { ...style, overlays: style.overlays.filter((overlay) => overlay.type !== "image") };
}

type Result = { ok: true; id: string } | { ok: false; error: string };

export async function createPlatformTemplateAction(input: { name: string; description?: string; category: string; spec: unknown }): Promise<Result> {
  const staff = await chartTemplateStaff();
  if (!staff) return { ok: false, error: "You need permission to manage apps." };
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the template." };
  const last = await platformTx((tx) => tx.chartPlatformTemplate.aggregate({ _max: { sortOrder: true } }));
  const row = await platformTx((tx) =>
    tx.chartPlatformTemplate.create({
      data: {
        name,
        description: String(input.description ?? "").trim().slice(0, 300),
        category: cleanCategory(input.category),
        style: lookOf(input.spec) as unknown as Prisma.InputJsonValue,
        sortOrder: (last._max.sortOrder ?? 0) + 10,
        createdById: staff.userId,
      },
    }),
  );
  await appendPlatformAudit({ actorId: staff.userId, action: "chart.platform_template.created", targetType: "chart_platform_template", targetId: row.id });
  // Organizations get their copy the next time they open ChartBuilder.
  recheckStarterTemplates();
  return { ok: true, id: row.id };
}

export async function updatePlatformTemplateAction(input: { templateId: string; name: string; description?: string; category: string; spec: unknown }): Promise<Result> {
  const staff = await chartTemplateStaff();
  if (!staff) return { ok: false, error: "You need permission to manage apps." };
  const current = await getPlatformTemplate(String(input.templateId ?? ""));
  if (!current || current.deletedAt) return { ok: false, error: "That template no longer exists." };
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the template." };
  const style = lookOf(input.spec);
  const next = { id: current.id, name, description: String(input.description ?? "").trim().slice(0, 300), category: cleanCategory(input.category, current.category), sortOrder: current.sortOrder, style };
  const copies = await platformTx(async (tx) => {
    await tx.chartPlatformTemplate.update({
      where: { id: current.id },
      data: { name: next.name, description: next.description, category: next.category, style: style as unknown as Prisma.InputJsonValue },
    });
    return syncCopies(tx, next);
  });
  await appendPlatformAudit({
    actorId: staff.userId,
    action: "chart.platform_template.updated",
    targetType: "chart_platform_template",
    targetId: current.id,
    metadata: { renamed: name !== current.name, categoryChanged: next.category !== current.category, organizationsUpdated: copies },
  });
  return { ok: true, id: current.id };
}

/** Move a template up or down in the list every organization sees. */
export async function movePlatformTemplateForm(formData: FormData) {
  const staff = await chartTemplateStaff();
  if (!staff) redirect(`${BACK}?error=You need permission to manage apps.`);
  const id = field(formData, "templateId", 40);
  const direction = field(formData, "direction", 5) === "up" ? -1 : 1;
  const moved = await platformTx(async (tx) => {
    const all = await tx.chartPlatformTemplate.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    const self = all.find((row) => row.id === id);
    if (!self) return false;
    // Swap with the neighbour in the same list (Promo or Publication), as the page shows them.
    const isPublication = (row: { category: string }) => row.category === "PUBLICATION";
    const group = all.filter((row) => isPublication(row) === isPublication(self));
    const index = group.findIndex((row) => row.id === id);
    const other = group[index + direction];
    if (!other) return false;
    const order = all.map((row) => row.id);
    const a = order.indexOf(self.id);
    const b = order.indexOf(other.id);
    [order[a], order[b]] = [other.id, self.id];
    for (const [position, rowId] of order.entries()) {
      const sortOrder = (position + 1) * 10;
      await tx.chartPlatformTemplate.update({ where: { id: rowId }, data: { sortOrder } });
      await tx.chartTemplate.updateMany({ where: { platformTemplateId: rowId }, data: { sortOrder } });
    }
    return true;
  });
  if (moved) await appendPlatformAudit({ actorId: staff.userId, action: "chart.platform_template.moved", targetType: "chart_platform_template", targetId: id });
  redirect(BACK);
}

/** Remove a template from every organization (soft: Restore brings it back). */
export async function deletePlatformTemplateForm(formData: FormData) {
  const staff = await chartTemplateStaff();
  if (!staff) redirect(`${BACK}?error=You need permission to manage apps.`);
  const template = await getPlatformTemplate(field(formData, "templateId", 40));
  if (!template || template.deletedAt) redirect(`${BACK}?error=That template no longer exists.`);
  const now = new Date();
  await platformTx(async (tx) => {
    await tx.chartPlatformTemplate.update({ where: { id: template.id }, data: { deletedAt: now } });
    // Copies an organization already hid keep their own date, so Restore leaves them hidden.
    await tx.chartTemplate.updateMany({ where: { platformTemplateId: template.id, deletedAt: null }, data: { deletedAt: now } });
  });
  await appendPlatformAudit({ actorId: staff.userId, action: "chart.platform_template.deleted", targetType: "chart_platform_template", targetId: template.id });
  redirect(`${BACK}?notice=${encodeURIComponent(`${template.name} was removed from every organization.`)}`);
}

export async function restorePlatformTemplateForm(formData: FormData) {
  const staff = await chartTemplateStaff();
  if (!staff) redirect(`${BACK}?error=You need permission to manage apps.`);
  const template = await getPlatformTemplate(field(formData, "templateId", 40));
  if (!template?.deletedAt) redirect(`${BACK}?error=That template is not removed.`);
  const removedAt = template.deletedAt;
  await platformTx(async (tx) => {
    await tx.chartPlatformTemplate.update({ where: { id: template.id }, data: { deletedAt: null } });
    await tx.chartTemplate.updateMany({ where: { platformTemplateId: template.id, deletedAt: { gte: removedAt } }, data: { deletedAt: null } });
  });
  await appendPlatformAudit({ actorId: staff.userId, action: "chart.platform_template.restored", targetType: "chart_platform_template", targetId: template.id });
  recheckStarterTemplates();
  redirect(`${BACK}?notice=${encodeURIComponent(`${template.name} is back for every organization.`)}`);
}
