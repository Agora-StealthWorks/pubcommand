"use server";

import { assertAgentMay } from "@/lib/auth";
import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { parseBulkRows } from "../../../../../modules/charts/bulk";
import { SIZE_PRESETS, normalizeData, normalizeSpec, styleOf, TEMPLATE_CATEGORIES, type SizePreset } from "../../../../../modules/charts/spec";
import { canEditTemplate, chartsAccess } from "./context";
import { STARTER_TEMPLATES } from "../../../../../modules/charts/templates";
import { imageSize } from "./export";
import { loadSeries, searchSymbols, todayIso, type SeriesResult } from "./market";
import { getPlatformTemplate } from "./platform-templates";
import { listTemplates, runBulk, saveChart } from "./server";
import { clampRateLimit, generateApiKey, normalizeScopes } from "../../../../../modules/charts/api-keys";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const UUID = /^[0-9a-f-]{36}$/i;

function field(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/** Bars for the live preview. The server fetches them; the browser only draws. */
export async function fetchSeriesAction(data: unknown): Promise<SeriesResult> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error, code: "forbidden" };
  return loadSeries(normalizeData(data, todayIso()));
}

export type SaveResult = { ok: true; id: string; overridden: boolean } | { ok: false; error: string };

export async function saveChartAction(input: { spec: unknown; chartId?: string | null; projectId?: string | null; name?: string; asCopy?: boolean }): Promise<SaveResult> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  const chartId = !input.asCopy && input.chartId && UUID.test(input.chartId) ? input.chartId : null;
  const projectId = input.projectId === undefined ? undefined : input.projectId && UUID.test(input.projectId) ? input.projectId : null;
  return saveChart(access.scope, { spec: input.spec, chartId, projectId, name: input.name });
}

export async function createProjectAction(input: { name: string; description?: string }): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  const name = input.name.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the project." };
  const project = await tenantDb(access.scope.organizationId).chartProject.create({
    data: { organizationId: access.scope.organizationId, brandId: access.scope.brandId, name, description: (input.description ?? "").trim().slice(0, 500), createdById: access.scope.actorId },
  });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.project.created", targetType: "chart_project", targetId: project.id });
  return { ok: true, id: project.id, name: project.name };
}

export async function createProjectForm(formData: FormData) {
  const result = await createProjectAction({ name: field(formData, "name", 120), description: field(formData, "description", 500) });
  if (!result.ok) redirect(`/charts/projects?error=${encodeURIComponent(result.error)}`);
  redirect(`/charts/projects/${result.id}?notice=Project created.`);
}

export async function renameProjectForm(formData: FormData) {
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/projects?error=${encodeURIComponent(access.error)}`);
  const id = field(formData, "projectId", 40);
  const name = field(formData, "name", 120);
  if (!UUID.test(id) || !name) redirect(`/charts/projects/${id}?error=Name the project.`);
  await tenantDb(access.scope.organizationId).chartProject.updateMany({ where: { id, brandId: access.scope.brandId, deletedAt: null }, data: { name, description: field(formData, "description", 500) } });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.project.updated", targetType: "chart_project", targetId: id });
  redirect(`/charts/projects/${id}?notice=Saved.`);
}

export async function deleteProjectForm(formData: FormData) {
  await assertAgentMay("delete", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/projects?error=${encodeURIComponent(access.error)}`);
  const id = field(formData, "projectId", 40);
  const db = tenantDb(access.scope.organizationId);
  const project = UUID.test(id) ? await db.chartProject.findFirst({ where: { id, brandId: access.scope.brandId, deletedAt: null } }) : null;
  if (!project) redirect("/charts/projects?error=That project no longer exists.");
  if (project.createdById !== access.scope.actorId && !access.canManage) redirect(`/charts/projects/${id}?error=Only the project's creator or a ChartBuilder admin can delete it.`);
  const now = new Date();
  await db.chartProject.updateMany({ where: { id }, data: { deletedAt: now } });
  await db.chart.updateMany({ where: { projectId: id, deletedAt: null }, data: { deletedAt: now } });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.project.deleted", targetType: "chart_project", targetId: id });
  redirect("/charts/projects?notice=Project deleted. Its charts are kept for the record.");
}

export async function deleteChartForm(formData: FormData) {
  await assertAgentMay("delete", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/projects?error=${encodeURIComponent(access.error)}`);
  const id = field(formData, "chartId", 40);
  const back = field(formData, "back", 200);
  const safeBack = back.startsWith("/charts") ? back : "/charts/projects";
  if (UUID.test(id)) {
    await tenantDb(access.scope.organizationId).chart.updateMany({ where: { id, brandId: access.scope.brandId }, data: { deletedAt: new Date() } });
    await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.deleted", targetType: "chart", targetId: id });
  }
  redirect(`${safeBack}${safeBack.includes("?") ? "&" : "?"}notice=Chart deleted.`);
}

export async function saveTemplateAction(input: { name: string; description?: string; category: string; spec: unknown }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  const name = input.name.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the template." };
  const category = (TEMPLATE_CATEGORIES as readonly string[]).includes(input.category) ? input.category : "PROMO";
  const spec = normalizeSpec(input.spec, todayIso());
  // Sizes stay in the chart's design units, so the template scales to every canvas like a starter.
  const scaled = styleOf(spec);
  const row = await tenantDb(access.scope.organizationId).chartTemplate.create({
    data: {
      organizationId: access.scope.organizationId,
      name,
      description: (input.description ?? "").trim().slice(0, 300),
      category,
      style: scaled as unknown as Prisma.InputJsonValue,
      createdById: access.scope.actorId,
    },
  });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.template.created", targetType: "chart_template", targetId: row.id });
  return { ok: true, id: row.id };
}

/** Save the editor's current look over an existing template (and its name, description and category). */
export async function updateTemplateAction(input: { templateId: string; name: string; description?: string; category: string; spec: unknown }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  const id = String(input.templateId ?? "");
  const db = tenantDb(access.scope.organizationId);
  const row = UUID.test(id) ? await db.chartTemplate.findFirst({ where: { id, deletedAt: null } }) : null;
  if (!row) return { ok: false, error: "That template no longer exists." };
  if (row.platformTemplateId) return { ok: false, error: "This is an app-wide template: it is changed in the platform console. Use “Save as new template” to keep your version." };
  if (!canEditTemplate(row, access)) return { ok: false, error: "Only a ChartBuilder admin (charts.write) can edit a predefined template." };
  const name = input.name.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the template." };
  const category = (TEMPLATE_CATEGORIES as readonly string[]).includes(input.category) ? input.category : row.category;
  const style = styleOf(normalizeSpec(input.spec, todayIso()));
  await db.chartTemplate.updateMany({
    where: { id },
    data: { name, description: (input.description ?? "").trim().slice(0, 300), category, style: style as unknown as Prisma.InputJsonValue },
  });
  await appendOrgAudit(access.scope.organizationId, {
    actorId: access.scope.actorId,
    action: "chart.template.updated",
    targetType: "chart_template",
    targetId: id,
    metadata: { renamed: name !== row.name, categoryChanged: category !== row.category },
  });
  return { ok: true, id };
}

export async function deleteTemplateForm(formData: FormData) {
  await assertAgentMay("delete", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/templates?error=${encodeURIComponent(access.error)}`);
  const id = field(formData, "templateId", 40);
  const db = tenantDb(access.scope.organizationId);
  const row = UUID.test(id) ? await db.chartTemplate.findFirst({ where: { id, deletedAt: null } }) : null;
  if (!row) redirect("/charts/templates?error=That template no longer exists.");
  const mine = row.createdById === access.scope.actorId;
  if (row.locked ? !access.canManage : !(mine || access.canManage)) redirect("/charts/templates?error=Only a ChartBuilder admin (charts.write) can delete that template.");
  await db.chartTemplate.updateMany({ where: { id }, data: { deletedAt: new Date() } });
  await appendOrgAudit(access.scope.organizationId, {
    actorId: access.scope.actorId,
    action: row.platformTemplateId ? "chart.template.hidden" : "chart.template.deleted",
    targetType: "chart_template",
    targetId: id,
  });
  redirect(`/charts/templates?notice=${encodeURIComponent(row.platformTemplateId ? `${row.name} is hidden for your organization.` : "Template deleted.")}`);
}

/**
 * Make a team template one of the organization's predefined templates (listed under Promo / Publication for
 * everyone, edited and deleted only by ChartBuilder admins), or turn one back into an ordinary team template.
 */
export async function setTemplatePredefinedForm(formData: FormData) {
  await assertAgentMay("write", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/templates?error=${encodeURIComponent(access.error)}`);
  if (!access.canManage) redirect("/charts/templates?error=Only a ChartBuilder admin (charts.write) can choose the predefined templates.");
  const id = field(formData, "templateId", 40);
  const on = field(formData, "predefined", 5) === "1";
  const db = tenantDb(access.scope.organizationId);
  const row = UUID.test(id) ? await db.chartTemplate.findFirst({ where: { id, deletedAt: null } }) : null;
  if (!row) redirect("/charts/templates?error=That template no longer exists.");
  if (row.platformTemplateId) redirect("/charts/templates?error=App-wide templates are chosen in the platform console.");
  await db.chartTemplate.updateMany({ where: { id }, data: { locked: on } });
  await appendOrgAudit(access.scope.organizationId, {
    actorId: access.scope.actorId,
    action: on ? "chart.template.predefined" : "chart.template.unpredefined",
    targetType: "chart_template",
    targetId: id,
  });
  redirect(`/charts/templates?notice=${encodeURIComponent(on ? `${row.name} is now one of your organization's templates.` : `${row.name} is now a team template.`)}`);
}

/** Put a starter template (e.g. Promo · Midnight) back to the design in code: name, description, type and look. Admins only. */
export async function resetStarterTemplateForm(formData: FormData) {
  await assertAgentMay("write", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/templates?error=${encodeURIComponent(access.error)}`);
  if (!access.canManage) redirect("/charts/templates?error=Only a ChartBuilder admin (charts.write) can reset a starter template.");
  const id = field(formData, "templateId", 40);
  const db = tenantDb(access.scope.organizationId);
  const row = UUID.test(id) ? await db.chartTemplate.findFirst({ where: { id, deletedAt: null } }) : null;
  const starter = row?.slug && !row.platformTemplateId ? STARTER_TEMPLATES.find((candidate) => candidate.slug === row.slug) : undefined;
  if (!row || !starter) redirect("/charts/templates?error=Only starter templates made for your organization can be reset.");
  await db.chartTemplate.updateMany({
    where: { id },
    data: { name: starter.name, description: starter.description, category: starter.category, style: starter.style as unknown as Prisma.InputJsonValue },
  });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.template.reset", targetType: "chart_template", targetId: id });
  redirect(`/charts/templates?notice=${encodeURIComponent(`${starter.name} is back to its original design.`)}`);
}

/** Bring back a deleted template (a starter like Promo · Midnight, or a team one). Same permission as deleting it. */
export async function restoreTemplateForm(formData: FormData) {
  await assertAgentMay("write", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/templates?error=${encodeURIComponent(access.error)}`);
  const id = field(formData, "templateId", 40);
  const db = tenantDb(access.scope.organizationId);
  const row = UUID.test(id) ? await db.chartTemplate.findFirst({ where: { id, deletedAt: { not: null } } }) : null;
  if (!row) redirect("/charts/templates?error=That template is not deleted.");
  const mine = row.createdById === access.scope.actorId;
  if (row.locked ? !access.canManage : !(mine || access.canManage)) redirect("/charts/templates?error=Only a ChartBuilder admin (charts.write) can restore that template.");
  if (row.platformTemplateId) {
    const platform = await getPlatformTemplate(row.platformTemplateId);
    if (!platform || platform.deletedAt) redirect("/charts/templates?error=That app-wide template was removed in the platform console.");
  }
  await db.chartTemplate.updateMany({ where: { id }, data: { deletedAt: null } });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.template.restored", targetType: "chart_template", targetId: id });
  redirect(`/charts/templates?notice=${encodeURIComponent(`${row.name} restored.`)}`);
}

export async function uploadImageAction(formData: FormData): Promise<{ ok: true; id: string; aspect: number } | { ok: false; error: string }> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "Images must be 5 MB or smaller." };
  const data = new Uint8Array(await file.arrayBuffer());
  const size = imageSize(data);
  if (!size || size.width < 1 || size.height < 1) return { ok: false, error: "That image could not be read. Use a PNG, JPG, SVG, WebP or GIF." };
  const row = await tenantDb(access.scope.organizationId).chartAsset.create({
    data: {
      organizationId: access.scope.organizationId,
      brandId: access.scope.brandId,
      filename: file.name.slice(0, 200),
      mimeType: size.mime,
      width: size.width,
      height: size.height,
      size: data.length,
      data,
      createdById: access.scope.actorId,
    },
  });
  await appendOrgAudit(access.scope.organizationId, {
    actorId: access.scope.actorId,
    action: "chart.asset.uploaded",
    targetType: "chart_asset",
    targetId: row.id,
    metadata: { mimeType: size.mime, width: size.width, height: size.height, bytes: data.length },
  });
  return { ok: true, id: row.id, aspect: size.width / size.height };
}

/** The organization's uploaded chart images (logos), newest first, so the team can add one again without uploading. */
export async function listImagesAction(): Promise<{ id: string; filename: string; aspect: number }[]> {
  const access = await chartsAccess();
  if (!access.ok) return [];
  const rows = await tenantDb(access.scope.organizationId).chartAsset.findMany({
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { id: true, filename: true, width: true, height: true },
  });
  return rows.map((row) => ({ id: row.id, filename: row.filename, aspect: row.height > 0 ? row.width / row.height : 1 }));
}

export async function startBulkForm(formData: FormData) {
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/bulk?error=${encodeURIComponent(access.error)}`);
  const parsed = parseBulkRows(String(formData.get("rows") ?? "").slice(0, 40_000));
  if (parsed.errors.length) redirect(`/charts/bulk?error=${encodeURIComponent(parsed.errors.slice(0, 4).join(" "))}`);
  if (!parsed.rows.length) redirect("/charts/bulk?error=Add at least one row.");
  const templates = await listTemplates(access.scope.organizationId);
  const template = templates.find((t) => t.id === field(formData, "templateId", 40)) ?? templates[0];
  if (!template) redirect("/charts/bulk?error=Add a template first.");
  const preset = field(formData, "size", 20) as SizePreset;
  const size = SIZE_PRESETS[preset] ? { preset, w: SIZE_PRESETS[preset].w, h: SIZE_PRESETS[preset].h } : { preset: "promo" as const, w: 2000, h: 1000 };
  const db = tenantDb(access.scope.organizationId);
  const batch = await db.chartBatch.create({
    data: {
      organizationId: access.scope.organizationId,
      brandId: access.scope.brandId,
      status: "QUEUED",
      rows: parsed.rows as unknown as Prisma.InputJsonValue,
      design: { templateId: template.id, style: template.style, size } as unknown as Prisma.InputJsonValue,
      total: parsed.rows.length,
      createdById: access.scope.actorId,
    },
  });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.bulk.started", targetType: "chart_batch", targetId: batch.id });
  const scope = access.scope;
  after(() => runBulk(scope, batch.id));
  redirect(`/charts/bulk/${batch.id}`);
}

export async function saveBatchToProjectForm(formData: FormData) {
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/bulk?error=${encodeURIComponent(access.error)}`);
  const batchId = field(formData, "batchId", 40);
  const db = tenantDb(access.scope.organizationId);
  let projectId = field(formData, "projectId", 40);
  const newName = field(formData, "newProject", 120);
  if (newName) {
    const created = await createProjectAction({ name: newName });
    if (!created.ok) redirect(`/charts/bulk/${batchId}?error=${encodeURIComponent(created.error)}`);
    projectId = created.id;
  }
  const project = UUID.test(projectId) ? await db.chartProject.findFirst({ where: { id: projectId, brandId: access.scope.brandId, deletedAt: null } }) : null;
  if (!project || !UUID.test(batchId)) redirect(`/charts/bulk/${batchId}?error=Pick a project or name a new one.`);
  await db.chart.updateMany({ where: { batchId, brandId: access.scope.brandId, deletedAt: null }, data: { projectId: project.id } });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.bulk.saved_to_project", targetType: "chart_batch", targetId: batchId });
  redirect(`/charts/projects/${project.id}?notice=Bulk charts added to the project.`);
}

/** Ticker search for the editor (provider search, cached a day per query). */
export async function searchTickersAction(query: string): Promise<Array<{ symbol: string; name: string; kind: string; exchange: string }>> {
  const access = await chartsAccess();
  if (!access.ok) return [];
  const q = String(query ?? "").trim().slice(0, 40);
  if (q.length < 1) return [];
  return (await searchSymbols(q)).map((hit) => ({ symbol: hit.symbol, name: hit.name, kind: hit.kind, exchange: hit.exchange }));
}

export type ApiKeyState = { ok: true; key: string; name: string } | { ok: false; error: string } | null;

/** Create a bot API key for the current brand. The key is returned once and only its hash is stored. */
export async function createApiKeyAction(_previous: ApiKeyState, formData: FormData): Promise<ApiKeyState> {
  const access = await chartsAccess();
  if (!access.ok) return { ok: false, error: access.error };
  if (!access.canManage) return { ok: false, error: "Only ChartBuilder admins (charts.write) can create API keys." };
  const name = field(formData, "name", 80);
  if (!name) return { ok: false, error: "Name the key, for example GrokBot." };
  const scopes = normalizeScopes(formData.getAll("scopes"));
  if (!scopes.length) return { ok: false, error: "Pick at least one scope." };
  const generated = generateApiKey();
  const row = await tenantDb(access.scope.organizationId).chartApiKey.create({
    data: {
      organizationId: access.scope.organizationId,
      brandId: access.scope.brandId,
      name,
      prefix: generated.prefix,
      keyHash: generated.hash,
      scopes,
      rateLimit: clampRateLimit(formData.get("rateLimit")),
      createdById: access.scope.actorId,
    },
  });
  await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.api_key.created", targetType: "chart_api_key", targetId: row.id, metadata: { scopes, brandId: access.scope.brandId } });
  return { ok: true, key: generated.key, name };
}

export async function revokeApiKeyForm(formData: FormData) {
  await assertAgentMay("delete", "charts");
  const access = await chartsAccess();
  if (!access.ok) redirect(`/charts/api?error=${encodeURIComponent(access.error)}`);
  if (!access.canManage) redirect("/charts/api?error=Only ChartBuilder admins (charts.write) can revoke API keys.");
  const id = field(formData, "keyId", 40);
  if (!UUID.test(id)) redirect("/charts/api?error=That key no longer exists.");
  const revoked = await tenantDb(access.scope.organizationId).chartApiKey.updateMany({ where: { id, brandId: access.scope.brandId, revokedAt: null }, data: { revokedAt: new Date(), revokedById: access.scope.actorId } });
  if (revoked.count) await appendOrgAudit(access.scope.organizationId, { actorId: access.scope.actorId, action: "chart.api_key.revoked", targetType: "chart_api_key", targetId: id });
  redirect("/charts/api?notice=Key revoked. Requests with it now get 401.");
}
