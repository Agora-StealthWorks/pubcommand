import { loadProject, type LoadedProject } from "../promo-projects/data";
import { draftAccess, lockedLine } from "../promo-projects/draft-access";
import { listDrafts, loadDraft, countDrafts, requestAnalysis, runDraftAnalysisLater, type DraftRow } from "../promo-projects/drafts";
import { goLive } from "../promo-projects/go-live";
import type { ProjectScope } from "../promo-projects/records";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { ToolError, UUID, str, type Tool } from "./tool-kit";

/**
 * Draft copy of promo projects for organization AI agents. An agent works for the person who owns it
 * (agent.ownerUserId): it reads a project's drafts only when that person may (the project's owner, a copywriter or
 * someone it is shared with, or anyone once the copy has opened; draft-access.ts). Agents never hold View promo
 * drafts (AGENT_NEVER_PERMISSIONS). Analyze and Go Live also need editorial.write. Draft text and analyses are only
 * returned here, never written anywhere else.
 */

const MAX_TEXT = 200_000;

const canRead = (ctx: AgentContext) => ctx.scope === "organization" && ctx.subject.entitledModuleIds.includes("editorial") && ctx.brands.some((b) => agentCan(ctx, "editorial.read", b.id));
const canWrite = (ctx: AgentContext) => canRead(ctx) && ctx.brands.some((b) => agentCan(ctx, "editorial.write", b.id));

type Found = { loaded: LoadedProject; brand: { id: string; name: string }; visible: boolean };

async function project(ctx: AgentContext, args: Record<string, unknown>, write: boolean): Promise<Found> {
  if (ctx.scope !== "organization") throw new ToolError("Promo drafts are only for organization agents.");
  const brand = pickBrand(ctx, args.brand);
  if (!brand) throw new ToolError("No brand by that name you can work in. Call list_brands.");
  if (!agentCan(ctx, "editorial.read", brand.id)) throw new ToolError("You do not have permission to see the calendar (editorial.read).");
  if (write && !agentCan(ctx, "editorial.write", brand.id)) throw new ToolError("You do not have permission to change the calendar (editorial.write).");
  const id = (str(args, "project", 40) ?? "").trim();
  if (!UUID.test(id)) throw new ToolError("project must be a promo project id (calendar_list with kinds [\"promo\"]).");
  const loaded = await loadProject(ctx.organization.id, id);
  if (!loaded || loaded.project.brandId !== brand.id) throw new ToolError(`No promo project ${id} in ${brand.name}.`);
  // The person the agent works for; agents never have View promo drafts.
  const visible = draftAccess({ userId: ctx.agent.ownerUserId, viewAll: false, project: loaded.project }) !== null;
  return { loaded, brand, visible };
}

function locked(loaded: LoadedProject): string {
  const opensAt = loaded.stages.find((s) => s.opensCopy)?.name ?? null;
  return `${lockedLine(opensAt)} Your owner is not on this project, so its drafts stay hidden.`;
}

function draftJson(d: DraftRow) {
  return {
    id: d.id,
    label: d.label,
    uploadedAt: d.createdAt.toISOString(),
    words: d.wordCount,
    file: d.filename,
    note: d.note,
    live: d.live,
    analysis:
      d.analysis
        ? { status: d.analysisStatus, score: d.analysis.score, band: d.analysis.band, groups: d.analysis.groups, strengths: d.analysis.strengths, workOn: d.analysis.workOn, parts: d.analysis.parts, changeSincePrevious: d.change, ...(d.analysisError ? { error: d.analysisError } : {}) }
        : { status: d.analysisStatus, ...(d.analysisError ? { error: d.analysisError } : {}) },
  };
}

const where = { brand: { type: "string", description: "Brand id, slug or name (default: the first brand)." }, project: { type: "string", description: "The promo project id." } };

function scopeOf(ctx: AgentContext, brandId: string): ProjectScope {
  return { organizationId: ctx.organization.id, brandId, actorId: ctx.agent.userId, userId: ctx.agent.userId };
}

export const PROMO_DRAFT_TOOLS: Tool[] = [
  {
    name: "promo_drafts_list",
    title: "List a promo project's drafts",
    description:
      "The drafts of a promo project (newest first): label, upload date, words, file name, whether it is the live copy, and its analysis (score out of 100, group scores out of 10, what works, what to work on, change since the previous draft). Only when the person you work for is on the project or its copy has opened; otherwise just the number of drafts.",
    inputSchema: { type: "object", properties: where, required: ["project"], additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const { loaded, visible } = await project(ctx, args, false);
      if (!visible) return { data: { project: loaded.promo.title, drafts: await countDrafts(ctx.organization.id, loaded.project.id), copy: locked(loaded) }, targetType: "promo_project", targetId: loaded.project.id };
      const drafts = await listDrafts(ctx.organization.id, loaded.project.id);
      return { data: { project: loaded.promo.title, lifecycle: loaded.promo.lifecycle, drafts: drafts.map(draftJson) }, targetType: "promo_project", targetId: loaded.project.id };
    },
  },
  {
    name: "promo_draft_get",
    title: "Read a promo draft",
    description: "One draft of a promo project with its copy (text) and analysis. Only when the person you work for is on the project or its copy has opened.",
    inputSchema: { type: "object", properties: { ...where, draft: { type: "string", description: "The draft id (promo_drafts_list)." } }, required: ["project", "draft"], additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const { loaded, visible } = await project(ctx, args, false);
      if (!visible) throw new ToolError(locked(loaded));
      const id = (str(args, "draft", 40) ?? "").trim();
      const draft = UUID.test(id) ? await loadDraft(ctx.organization.id, loaded.project.id, id) : null;
      if (!draft) throw new ToolError("No such draft on this project. Call promo_drafts_list.");
      const row = (await listDrafts(ctx.organization.id, loaded.project.id)).find((d) => d.id === draft.id);
      return {
        data: { ...(row ? draftJson(row) : { id: draft.id, label: draft.label }), text: draft.text.slice(0, MAX_TEXT), ...(draft.text.length > MAX_TEXT ? { truncated: true } : {}) },
        targetType: "promo_draft",
        targetId: draft.id,
      };
    },
  },
  {
    name: "promo_draft_analyze",
    title: "Analyze a promo draft",
    description: "Run the Promo Analyzer's copy score on a draft (default: the newest). It takes a few minutes; read the result with promo_drafts_list. The result stays with the draft (never in the Promo Analyzer or the Brain).",
    inputSchema: { type: "object", properties: { ...where, draft: { type: "string", description: "The draft id (default: the newest draft)." } }, required: ["project"], additionalProperties: false },
    effect: "write",
    permission: "editorial.write",
    available: canWrite,
    run: async (ctx, args) => {
      const { loaded, brand, visible } = await project(ctx, args, true);
      if (!visible) throw new ToolError(locked(loaded));
      let id = (str(args, "draft", 40) ?? "").trim();
      if (!id) id = (await listDrafts(ctx.organization.id, loaded.project.id))[0]?.id ?? "";
      if (!UUID.test(id)) throw new ToolError("This project has no drafts yet.");
      const r = await requestAnalysis(scopeOf(ctx, brand.id), loaded.project.id, id, "agent");
      if (!r.ok) throw new ToolError(r.error);
      if (r.queued) runDraftAnalysisLater(ctx.organization.id, id);
      return { data: { message: r.queued ? `Analyzing ${r.label}: it takes a few minutes.` : `${r.label} is already being analyzed.` }, targetType: "promo_draft", targetId: id };
    },
  },
  {
    name: "promo_go_live",
    title: "Go Live with a promo draft",
    description:
      "Make a promo project's draft promo live with one of its drafts (default: the newest): the draft becomes the promo's live copy (Promo Analyzer), everyone in the organization sees it, the Brain learns the promo and the project moves to the launch stage. Only when the person you work for is on the project or its copy has opened. It cannot be undone by an agent.",
    inputSchema: { type: "object", properties: { ...where, draft: { type: "string", description: "The draft id to publish (default: the newest draft)." } }, required: ["project"], additionalProperties: false },
    effect: "write",
    permission: "editorial.write",
    available: canWrite,
    run: async (ctx, args) => {
      const { loaded, brand, visible } = await project(ctx, args, true);
      if (!visible) throw new ToolError(locked(loaded));
      const id = (str(args, "draft", 40) ?? "").trim();
      const r = await goLive(scopeOf(ctx, brand.id), loaded, { draftId: UUID.test(id) ? id : null, moveToLaunch: true, who: ctx.agent.name, draftsVisible: visible });
      if (!r.ok) throw new ToolError(r.error);
      return { data: { message: `${r.label} is live${r.movedTo ? `; the project is in ${r.movedTo}` : ""}.`, versionId: r.versionId }, targetType: "promo_project", targetId: loaded.project.id };
    },
  },
];
