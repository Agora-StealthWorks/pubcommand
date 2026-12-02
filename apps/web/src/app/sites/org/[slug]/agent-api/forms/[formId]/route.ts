import { NextResponse } from "next/server";
import { tenantDb } from "@pubcommand/db";
import { readAgentPassFromRequest } from "@/lib/auth";
import { runReturningAction } from "@/features/agents/action-redirect";
import { saveForm } from "@/features/forms/actions";
import { builderSettings, listFolders, listThemes, loadForm, loadResponses } from "@/features/forms/data";
import { formsAccess, publicFormUrl } from "@/features/forms/guard";
import { BUILDER_GUIDE, SETTING_HELP, fieldTypeCatalog, prepareFormSave } from "../../../../../../../../../../modules/forms/agent-save";
import { exportColumns } from "../../../../../../../../../../modules/forms/export";
import { answerText } from "../../../../../../../../../../modules/forms/fields";
import { cleanEndRules } from "../../../../../../../../../../modules/forms/logic";
import { STARTERS } from "../../../../../../../../../../modules/forms/starters";
import { publishProblems } from "../../../../../../../../../../modules/forms/theme";
import { withBufferedBody } from "@/lib/buffered-body";

/**
 * The form builder for AI agents. The builder saves fields, rules and settings from the browser
 * as JSON (saveForm, no HTML form), so the page bridge's submit_form cannot drive it; the form
 * tools (features/agents/builder-tools.ts) call this instead. Only requests carrying a valid
 * agent pass reach it, and saving runs the builder's own saveForm, so permissions, validation,
 * sanitizing and the audit log are the same as for a person.
 *
 * GET: the form as the builder holds it, its choices and every field type.
 * GET ?responses=complete|partial|flagged|all: the responses, as the Results table shows them (forms.export).
 * PUT: save (fields / endRules / settings; see modules/forms/agent-save.ts for the merge).
 */

type Params = { params: Promise<{ slug: string; formId: string }> };

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404 });
const STATUSES = new Set(["complete", "partial", "flagged", "all"]);

function day(value: string | null, endOfDay = false): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : new Date(date.getTime() + (endOfDay ? 86_400_000 : 0));
}

export async function GET(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, formId } = await params;
  const url = new URL(request.url);
  const wantsResponses = url.searchParams.has("responses");
  const access = await formsAccess(slug, wantsResponses ? "forms.export" : "forms.read");
  if (access.kind !== "ok") return NextResponse.json({ error: access.kind === "denied" ? `${access.title}${wantsResponses ? " (reading responses needs forms.export)" : ""}.` : "Not found." }, { status: access.kind === "denied" ? 403 : 404 });
  const { ctx, canWrite, canExport } = access;
  const loaded = await loadForm(ctx.resolved.id, ctx.brand.id, formId);
  if (!loaded) return notFound();
  const { form, fields } = loaded;

  if (wantsResponses) {
    const wanted = url.searchParams.get("responses") || "complete";
    const status = STATUSES.has(wanted) ? wanted : "complete";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
    const rows = await loadResponses(ctx.resolved.id, form.id, { status: status === "all" ? undefined : status, from: day(url.searchParams.get("from")), to: day(url.searchParams.get("to"), true) });
    const columns = exportColumns(fields);
    return NextResponse.json({
      form: { id: form.id, title: form.title },
      status,
      total: rows.length,
      shown: Math.min(rows.length, limit),
      questions: columns.map((column) => ({ id: column.field.id, title: column.title, type: column.field.type })),
      responses: rows.slice(0, limit).map((row) => ({
        id: row.id,
        status: row.status === "COMPLETE" ? "complete" : "partial",
        started_at: row.startedAt.toISOString(),
        completed_at: row.completedAt?.toISOString() ?? null,
        seconds: row.durationMs ? Math.round(row.durationMs / 1000) : null,
        ...(row.spamReason ? { flagged: row.spamReason } : {}),
        answers: Object.fromEntries(columns.map((column) => [column.title, answerText(column.field, row.answers[column.field.id])]).filter(([, text]) => text)),
        ...(row.utm ? { utm: row.utm } : {}),
      })),
    });
  }

  const db = tenantDb(ctx.resolved.id);
  const [themes, folders, responseCount] = await Promise.all([
    listThemes(ctx.resolved.id, ctx.brand.id),
    listFolders(ctx.resolved.id, ctx.brand.id),
    db.formResponse.count({ where: { formId: form.id, status: "COMPLETE", spamReason: null } }),
  ]);
  const endRules = cleanEndRules(fields, form.endRules);
  const theme = themes.find((item) => item.id === form.themeId) ?? null;
  return NextResponse.json({
    form: {
      id: form.id,
      title: form.title,
      status: form.status === "OPEN" ? "live" : form.status === "CLOSED" ? "closed" : "draft",
      public_link: await publicFormUrl(ctx.resolved.id, ctx.request.host, ctx.resolved.slug, form.slug),
      published_at: form.publishedAt?.toISOString() ?? null,
      complete_responses: responseCount,
      can_edit: canWrite,
      can_read_responses: canExport,
      // What would stop Publish right now (empty when it can go live).
      publish_problems: publishProblems({ title: form.title, slug: form.slug, fields, layout: form.layout === "single" ? "single" : "paginated", theme, endRules }),
    },
    fields,
    endRules,
    settings: builderSettings(form),
    choices: {
      themes: themes.map((item) => ({ id: item.id, name: item.name })),
      folders: folders.map((item) => ({ id: item.id, name: item.name })),
      layouts: ["paginated", "single"],
      starters: STARTERS.map((starter) => ({ key: starter.key, name: starter.name })),
    },
    settings_help: SETTING_HELP,
    field_types: fieldTypeCatalog(),
    guide: BUILDER_GUIDE,
    pages: {
      builder: `/forms/${form.id}`,
      results: `/forms/${form.id}/results`,
      notify_and_share: `/forms/${form.id}/connect`,
      themes: "/forms/themes",
    },
  });
}

async function handlePut(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, formId } = await params;
  const access = await formsAccess(slug, "forms.write");
  if (access.kind !== "ok") return NextResponse.json({ ok: false, error: access.kind === "denied" ? access.title : "Not found." }, { status: access.kind === "denied" ? 403 : 404 });
  const { ctx } = access;
  const loaded = await loadForm(ctx.resolved.id, ctx.brand.id, formId);
  if (!loaded) return notFound();
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "Send JSON: { fields?, endRules?, settings? }." }, { status: 400 });
  const prepared = prepareFormSave(
    { fields: loaded.fields, endRules: cleanEndRules(loaded.fields, loaded.form.endRules), settings: builderSettings(loaded.form) },
    body,
    () => crypto.randomUUID(),
  );
  const run = await runReturningAction(() => saveForm({ formId: loaded.form.id, fields: prepared.fields, endRules: prepared.endRules, settings: prepared.settings }));
  if (!run.ok) return NextResponse.json({ ok: false, error: run.error }, { status: 403 });
  const result = run.value;
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error, ignored: prepared.ignored }, { status: 400 });
  return NextResponse.json({ ok: true, slug: result.slug, publish_problems: result.warnings, ignored: prepared.ignored });
}

export const PUT = withBufferedBody(handlePut);
