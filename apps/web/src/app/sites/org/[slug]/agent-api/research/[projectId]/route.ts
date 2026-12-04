import { NextResponse } from "next/server";
import { tenantDb } from "@pubcommand/db";
import { readAgentPassFromRequest } from "@/lib/auth";
import { runFormAction } from "@/features/agents/action-redirect";
import { addSource } from "@/features/research/actions";
import { saveResearchLinks } from "@/features/research/link-actions";
import { canEdit, canManage, projectFor, researchContext } from "@/features/research/context";
import { exportModel, isBusy, isStale, loadProjectContents } from "@/features/research/data";
import { outlineAction, type OutlineOp } from "@/features/research/outline-actions";
import { outlineMarkdown } from "../../../../../../../../../../modules/research/export";
import { CARD_TYPES } from "../../../../../../../../../../modules/research/extract";
import { withBufferedBody } from "@/lib/buffered-body";

/**
 * Research Extractor for AI agents. The outline board changes the outline from the browser
 * (outlineAction, no HTML form) and the "Add a source" form switches its fields with JavaScript
 * (and takes PDF / Word files), so the page bridge's submit_form cannot drive them; the research
 * tools (features/agents/builder-tools.ts) call this instead. Only requests carrying a valid agent
 * pass reach it, and every change runs the app's own action (outlineAction, addSource), so access,
 * validation and the audit log are the same as for a person.
 *
 * GET: the whole project (sources and their status, cards, groups, outline, Markdown export).
 * PUT: { ops: [...] } outline changes, applied in order.
 * PATCH: { idea?: id | null, promo_project?: id | null } links (null unlinks), through saveResearchLinks.
 * POST: add a source (text, web link, PDF / Word / text file, YouTube, X post); cards are then
 *       extracted in the background by PubCommand's AI, exactly as when a person adds one.
 */

type Params = { params: Promise<{ slug: string; projectId: string }> };

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404 });
const MAX_OPS = 100;
const ID_KEYS = ["sectionId", "bulletId", "cardId", "fromBulletId"] as const;
const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
};
/** Base64 of a 40 MB file still fits the 60 MB request limit. */
const MAX_FILE_BYTES = 40 * 1024 * 1024;

async function load(slug: string, projectId: string) {
  const context = await researchContext(slug);
  if (!context.ok) return { ok: false as const, response: NextResponse.json({ error: context.error }, { status: context.status }) };
  const found = await projectFor(context.viewer, projectId);
  if (!found) return { ok: false as const, response: notFound() };
  return { ok: true as const, viewer: context.viewer, ...found };
}

function runState(status: string, updatedAt: Date, error: string | null) {
  return { status: isStale(status, updatedAt) ? "INTERRUPTED" : status, ...(error ? { error } : {}) };
}

export async function GET(_request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, projectId } = await params;
  const found = await load(slug, projectId);
  if (!found.ok) return found.response;
  const { viewer, project, access, ownerOnly } = found;
  // An idea's id is shown only to its owner (ideas are private); research is owner-only while linked to an idea alone.
  const ideaMine = Boolean(project.ideaId && project.idea?.ownerId === viewer.userId);
  const { sources, cards, outline } = await loadProjectContents(viewer.organizationId, project.id);
  const groups = new Map<string, number>();
  for (const card of cards) groups.set(card.groupName ?? "", (groups.get(card.groupName ?? "") ?? 0) + 1);
  const busy = sources.some((source) => isBusy(source.status) && !isStale(source.status, source.updatedAt)) || [project.groupStatus, project.condenseStatus].some((status) => isBusy(status) && !isStale(status, project.updatedAt));
  return NextResponse.json({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      access,
      can_edit: canEdit(access),
      can_manage: canManage(access),
      share_with_brain: project.shareWithBrain,
      public_link_on: project.publicEnabled && !ownerOnly,
      links: {
        idea: ideaMine ? project.ideaId : project.ideaId ? "private" : null,
        promo_project: project.promoProjectId && project.promoProject && !project.promoProject.deletedAt ? project.promoProjectId : null,
        // True while linked to a Big Idea and no promo project: only the idea's owner sees it (no admins, shares, Brain).
        owner_only: ownerOnly,
      },
      grouping: runState(project.groupStatus, project.updatedAt, project.groupError),
      condensing: runState(project.condenseStatus, project.updatedAt, project.condenseError),
      // True while the AI is still extracting, grouping or condensing: read the project again in a minute.
      working: busy,
    },
    sources: sources.map((source) => ({
      id: source.id,
      title: source.title,
      kind: source.kind,
      input: source.inputType,
      ref: source.sourceRef,
      ...runState(source.status, source.updatedAt, source.error),
      cards: source.cardCount,
      summary: source.summary,
      ...(source.readVia ? { read_via: source.readVia } : {}),
      added_at: source.createdAt.toISOString(),
    })),
    groups: [...groups].map(([name, count]) => ({ name: name || null, cards: count })),
    cards,
    outline,
    markdown: outlineMarkdown(exportModel({ name: project.name, description: project.description, brandName: viewer.brand.name, cards, outline, includeUnplaced: outline.length === 0 })),
    card_types: CARD_TYPES,
    pages: {
      // Sources, cards and groups (forms: Suggest groups, Condense, add / edit / delete a card, rename a group, re-run or remove a source).
      research: `/research/${project.id}`,
      outline: `/research/${project.id}?tab=outline`,
      // Owner or admin: name and description, sharing, public link, Brain sharing, delete.
      settings: `/research/${project.id}?tab=settings`,
      word_export: `/research/${project.id}/export?format=docx`,
    },
  });
}

type Op = Record<string, unknown> & { op?: unknown; as?: unknown };

async function handlePut(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, projectId } = await params;
  const found = await load(slug, projectId);
  if (!found.ok) return found.response;
  const { viewer, project } = found;
  const body = (await request.json().catch(() => null)) as { ops?: unknown } | null;
  const ops = Array.isArray(body?.ops) ? (body.ops as Op[]) : null;
  if (!ops || !ops.length) return NextResponse.json({ ok: false, error: "Send { ops: [ ... ] } with at least one outline change." }, { status: 400 });
  if (ops.length > MAX_OPS) return NextResponse.json({ ok: false, error: `At most ${MAX_OPS} changes per call.` }, { status: 400 });
  const db = tenantDb(viewer.organizationId);
  const sectionIds = async () => new Set((await db.researchSection.findMany({ where: { projectId: project.id }, select: { id: true } })).map((row) => row.id));
  const bulletIds = async () => new Set((await db.researchBullet.findMany({ where: { projectId: project.id }, select: { id: true } })).map((row) => row.id));
  // Names given with "as" on addSection / addBullet, for later changes in the same call.
  const named = new Map<string, string>();
  const done: { op: string; created?: string }[] = [];
  for (const [index, raw] of ops.entries()) {
    if (!raw || typeof raw !== "object") return NextResponse.json({ ok: false, error: `Change ${index + 1} is not an object.`, done }, { status: 400 });
    const op: Record<string, unknown> = { ...raw };
    for (const key of ID_KEYS) if (typeof op[key] === "string" && named.has(op[key] as string)) op[key] = named.get(op[key] as string);
    const adds = op.op === "addSection" ? "section" : op.op === "addBullet" ? "bullet" : null;
    const before = adds === "section" ? await sectionIds() : adds === "bullet" ? await bulletIds() : null;
    const result = await outlineAction(project.id, op as unknown as OutlineOp);
    if (!result.ok) return NextResponse.json({ ok: false, error: `Change ${index + 1} (${String(op.op)}): ${result.error}`, done }, { status: 400 });
    let created: string | undefined;
    if (before) created = [...(adds === "section" ? await sectionIds() : await bulletIds())].find((id) => !before.has(id));
    if (created && typeof raw.as === "string" && raw.as.trim()) named.set(raw.as.trim(), created);
    done.push({ op: String(op.op), ...(created ? { created } : {}) });
  }
  const { outline } = await loadProjectContents(viewer.organizationId, project.id);
  return NextResponse.json({ ok: true, done, outline });
}

async function handlePost(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, projectId } = await params;
  const found = await load(slug, projectId);
  if (!found.ok) return found.response;
  const { viewer, project } = found;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "The source could not be read (it must be JSON, and under 60 MB)." }, { status: 400 });
  const value = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  const kind = value("kind") || "text";
  const form = new FormData();
  form.set("projectId", project.id);
  form.set("kind", kind);
  form.set("title", value("title"));
  if (kind === "text") {
    form.set("pasted", value("text"));
    form.set("pastedUrl", value("url"));
  } else if (kind === "url") form.set("url", value("url"));
  else if (kind === "youtube") {
    form.set("youtube", value("url"));
    form.set("transcript", value("text"));
  } else if (kind === "x") {
    form.set("xUrl", value("url"));
    form.set("xText", value("text"));
  } else if (kind === "file") {
    const filename = value("filename").trim().slice(0, 200) || "upload";
    const extension = filename.toLowerCase().split(".").pop() ?? "";
    if (!FILE_TYPES[extension]) return NextResponse.json({ ok: false, error: "filename must end in .pdf, .docx, .txt or .md." }, { status: 400 });
    const bytes = Buffer.from(value("file_base64").replace(/^data:[^,]*,/, "").replace(/\s+/g, ""), "base64");
    if (!bytes.length) return NextResponse.json({ ok: false, error: "file_base64 is empty." }, { status: 400 });
    if (bytes.length > MAX_FILE_BYTES) return NextResponse.json({ ok: false, error: "Files sent by an agent must be under 40 MB." }, { status: 400 });
    form.set("file", new File([new Uint8Array(bytes)], filename, { type: FILE_TYPES[extension] }));
  } else return NextResponse.json({ ok: false, error: 'kind must be "text", "url", "file", "youtube" or "x".' }, { status: 400 });

  const db = tenantDb(viewer.organizationId);
  const before = new Set((await db.researchSource.findMany({ where: { projectId: project.id }, select: { id: true } })).map((row) => row.id));
  const outcome = await runFormAction(addSource, form);
  if (!outcome.ok) return NextResponse.json({ ok: false, error: outcome.message ?? "The source was not added." }, { status: 400 });
  const added = (await db.researchSource.findMany({ where: { projectId: project.id }, select: { id: true, title: true, status: true } })).find((row) => !before.has(row.id)) ?? null;
  return NextResponse.json({ ok: true, message: outcome.message, source: added });
}

async function handlePatch(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, projectId } = await params;
  const found = await load(slug, projectId);
  if (!found.ok) return found.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || (!("idea" in body) && !("promo_project" in body))) return NextResponse.json({ ok: false, error: "Send idea and/or promo_project (an id, or null to unlink)." }, { status: 400 });
  const form = new FormData();
  form.set("projectId", found.project.id);
  form.set("back", `/research/${found.project.id}?tab=settings`);
  for (const [key, field] of [["idea", "ideaId"], ["promo_project", "promoProjectId"]] as const) {
    if (!(key in body)) continue;
    const value = body[key];
    if (value !== null && typeof value !== "string") return NextResponse.json({ ok: false, error: `${key} must be an id or null.` }, { status: 400 });
    form.set(field, value ?? "");
  }
  const outcome = await runFormAction(saveResearchLinks, form);
  if (!outcome.ok) return NextResponse.json({ ok: false, error: outcome.message ?? "The links were not changed." }, { status: 400 });
  return NextResponse.json({ ok: true, message: outcome.message });
}

export const PUT = withBufferedBody(handlePut);
export const PATCH = withBufferedBody(handlePatch);
export const POST = withBufferedBody(handlePost);
