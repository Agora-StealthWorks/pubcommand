import { tenantDb } from "@pubcommand/db";
import { bridgeAgent } from "./app-tools";
import type { AgentContext } from "./context";
import { callAgentApi, type BridgeAgent } from "./page-bridge";
import { ToolError, UUID, oneOf, str, type Tool } from "./tool-kit";

/**
 * Forms and Research Extractor for AI agents: the parts of those apps that work only with
 * JavaScript in a browser (the form builder's Save, the research outline board, the research
 * "Add a source" form and its file upload). Everything else in both apps is a plain page form
 * that open_page / submit_form already drive (create, publish, close, notify, themes; projects,
 * cards, groups, sharing). These tools call /agent-api/forms/<id> and /agent-api/research/<id>,
 * which accept only a signed agent pass and run the apps' own actions (saveForm, outlineAction,
 * addSource), so permissions, validation and the audit log match a person's.
 */

const organization = { type: "string", description: "Platform agents only: the organization (slug or id)." };

/** The record's own brand: an organization agent must have access to it. */
async function recordAgent(ctx: AgentContext, args: Record<string, unknown>, submitting: boolean, kind: "form" | "project"): Promise<{ agent: BridgeAgent; id: string }> {
  const agent = await bridgeAgent(ctx, { ...args, brand: undefined }, submitting);
  const id = (str(args, kind, 40) ?? "").trim().toLowerCase();
  if (!UUID.test(id)) throw new ToolError(kind === "form" ? "form must be the form's id (from /forms or its page address /forms/<id>)." : "project must be the project's id (from /research or its page address /research/<id>).");
  const db = tenantDb(agent.organizationId);
  const row = kind === "form" ? await db.form.findFirst({ where: { id, deletedAt: null }, select: { brandId: true } }) : await db.researchProject.findFirst({ where: { id, deletedAt: null }, select: { brandId: true } });
  if (!row || (!agent.anyBrand && !ctx.brands.some((b) => b.id === row.brandId))) throw new ToolError(`No ${kind} with that id you can work on.`);
  return { agent: { ...agent, brandId: row.brandId }, id };
}

function ignoredWarning(ignored: unknown, where: string): Record<string, string> {
  const list = Array.isArray(ignored) ? ignored.map(String) : [];
  if (!list.length) return {};
  return { warning: `Not saved (not recognised, so ignored): ${list.slice(0, 40).join(", ")}${list.length > 40 ? ` and ${list.length - 40} more` : ""}. Check the names against ${where}.` };
}

const OUTLINE_OPS = [
  '{ op: "addSection", title?, as? }',
  '{ op: "renameSection", sectionId, title }',
  '{ op: "deleteSection", sectionId }',
  '{ op: "moveSection", sectionId, direction: "up" | "down" }',
  '{ op: "addBullet", sectionId, text?, as? }',
  '{ op: "editBullet", bulletId, text }',
  '{ op: "deleteBullet", bulletId }',
  '{ op: "moveBullet", bulletId, direction }',
  '{ op: "placeCard", cardId, bulletId, fromBulletId? } (fromBulletId moves it off that bullet)',
  '{ op: "removeCard", cardId, bulletId }',
  '{ op: "moveCardStep", cardId, bulletId, direction }',
  '{ op: "fromGroups" } (empty outline only: one section per topic group, one bullet per card)',
];

export const BUILDER_TOOLS: Tool[] = [
  // ── Forms ────────────────────────────────────────────────────────────────
  {
    name: "get_form_builder",
    title: "Read a form in the form builder",
    description:
      "One form as the Forms builder holds it: its fields (questions, in order, with config, show/hide and skip rules), endRules (ending rules), settings (title, link name, layout, thank-you, theme, folder, opensAt / closesAt, response limit…), status, public link and publish_problems (what would stop Publish). Also every field type with its config keys and defaults, the choices (themes, folders, layouts) and a guide to rules. Change what you need and send it with save_form_builder. To create a form: submit_form on /forms (form \"Create and open the builder\", fields title and starter); to publish or close it: submit_form on /forms/<id> with the \"Publish\" or \"Close form\" button.",
    inputSchema: { type: "object", properties: { form: { type: "string", description: "The form id." }, organization }, required: ["form"], additionalProperties: false },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, false, "form");
      return { data: await callAgentApi(agent, `/agent-api/forms/${id}`), targetType: "form", targetId: id };
    },
  },
  {
    name: "save_form_builder",
    title: "Save a form's questions, rules and settings",
    description:
      'Save the form builder, as its Save button does. Send any of: fields (the WHOLE list, in order: fields left out are removed; a field with a saved id keeps what you do not send; a new field needs a type, and its id can be left out or be a short name of yours, e.g. "q_plan", that show/hide, skip and ending rules can point at), endRules (the whole list), settings (merged: keys left out keep their values). Choices can be plain strings. Returns publish_problems (what still stops Publish), the saved form, and a warning naming anything not recognised (not saved). Saving does not publish: a live form changes at once, a draft stays a draft.',
    inputSchema: {
      type: "object",
      properties: {
        form: { type: "string", description: "The form id." },
        fields: { type: "array", items: { type: "object" }, description: "Every field, in order (see get_form_builder: fields, field_types, guide)." },
        endRules: { type: "array", items: { type: "object" }, description: "Every ending rule, in order." },
        settings: { type: "object", description: "Settings to change (see get_form_builder: settings, settings_help)." },
        organization,
      },
      required: ["form"],
      additionalProperties: false,
    },
    effect: "write",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, true, "form");
      if (args.fields === undefined && args.endRules === undefined && args.settings === undefined) throw new ToolError("Send fields, endRules and/or settings.");
      const body = Object.fromEntries(["fields", "endRules", "settings"].filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
      const saved = await callAgentApi(agent, `/agent-api/forms/${id}`, "PUT", body);
      const now = await callAgentApi(agent, `/agent-api/forms/${id}`);
      return {
        data: {
          saved: true,
          ...ignoredWarning(saved.ignored, "get_form_builder (field keys, field_types[].config_keys, settings)"),
          publish_problems: saved.publish_problems,
          now: { form: now.form, fields: now.fields, endRules: now.endRules, settings: now.settings },
        },
        targetType: "form",
        targetId: id,
      };
    },
  },
  {
    name: "get_form_responses",
    title: "Read a form's responses",
    description:
      "A form's responses as the Results table shows them: each with its status, times and answers by question (plain text), newest first. Needs the Forms export permission (responses hold people's personal data). status: complete (default, spam held out), partial, flagged or all; from / to: YYYY-MM-DD; limit up to 500. Counts and charts: open_page /forms/<id>/results.",
    inputSchema: {
      type: "object",
      properties: {
        form: { type: "string", description: "The form id." },
        status: { type: "string", enum: ["complete", "partial", "flagged", "all"] },
        from: { type: "string", description: "First day, YYYY-MM-DD." },
        to: { type: "string", description: "Last day, YYYY-MM-DD." },
        limit: { type: "integer", minimum: 1, maximum: 500 },
        organization,
      },
      required: ["form"],
      additionalProperties: false,
    },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, false, "form");
      const query = new URLSearchParams({ responses: oneOf(args, "status", ["complete", "partial", "flagged", "all"] as const, "complete")! });
      for (const key of ["from", "to"]) {
        const value = str(args, key, 10);
        if (value) query.set(key, value);
      }
      if (args.limit !== undefined) query.set("limit", String(Math.round(Number(args.limit)) || 100));
      return { data: await callAgentApi(agent, `/agent-api/forms/${id}?${query}`), targetType: "form", targetId: id };
    },
  },

  // ── Research Extractor ───────────────────────────────────────────────────
  {
    name: "get_research_project",
    title: "Read a research project",
    description:
      "Everything in one Research Extractor project: its sources (with status: QUEUED / RUNNING while the AI extracts cards, DONE, FAILED with the error), the index cards (topic, summary, details, key points with their location, type, group, source), topic groups, the outline (sections → bullets → card ids), the Markdown export, and `working` (true while extraction, grouping or condensing is still running: read again in a minute). Projects are listed on /research; start one with submit_form on /research. Add sources with add_research_source; change the outline with edit_research_outline. Suggest groups, Condense, cards, groups, sharing and settings are forms on the project's pages (open_page / submit_form).",
    inputSchema: { type: "object", properties: { project: { type: "string", description: "The project id." }, organization }, required: ["project"], additionalProperties: false },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, false, "project");
      return { data: { ...(await callAgentApi(agent, `/agent-api/research/${id}`)), outline_ops: OUTLINE_OPS }, targetType: "research_project", targetId: id };
    },
  },
  {
    name: "add_research_source",
    title: "Add a source to a research project",
    description:
      'Add a source as the project\'s "Add and extract cards" form does; PubCommand\'s AI then writes 5 to 15 index cards from it in the background (about a minute; check with get_research_project). kind "text": text (the research text) and optional url (where it came from). "url": url of a public article or PDF. "file": file_base64 (the file, base64-encoded) and filename ending in .pdf, .docx, .txt or .md (up to 40 MB). "youtube": url, optional text (a transcript; else the captions are used). "x": url of the post (the last post for a thread), optional text if X blocks reading. title names the source (optional).',
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "The project id." },
        kind: { type: "string", enum: ["text", "url", "file", "youtube", "x"] },
        text: { type: "string" },
        url: { type: "string" },
        file_base64: { type: "string" },
        filename: { type: "string" },
        title: { type: "string" },
        organization,
      },
      required: ["project", "kind"],
      additionalProperties: false,
    },
    effect: "write",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, true, "project");
      const kind = oneOf(args, "kind", ["text", "url", "file", "youtube", "x"] as const, "text")!;
      const file = typeof args.file_base64 === "string" ? args.file_base64 : "";
      if (kind === "file" && !file) throw new ToolError("kind \"file\" needs file_base64 and filename.");
      if (file.length > 56_000_000) throw new ToolError("Files sent by an agent must be under 40 MB.");
      const body = {
        kind,
        text: str(args, "text", 400_000) ?? "",
        url: str(args, "url", 2000) ?? "",
        title: str(args, "title", 200) ?? "",
        ...(kind === "file" ? { file_base64: file, filename: str(args, "filename", 200) ?? "" } : {}),
      };
      const result = await callAgentApi(agent, `/agent-api/research/${id}`, "POST", body);
      const source = result.source as { id?: string } | null;
      return { data: result, targetType: "research_source", targetId: source?.id ?? id };
    },
  },
  {
    name: "edit_research_outline",
    title: "Change a research project's outline",
    description:
      `Change the outline as the outline board does (drag, add, rename, reorder). ops is a list of changes applied in order; it stops at the first one that fails. Changes: ${OUTLINE_OPS.join("; ")}. Ids come from get_research_project (outline, cards). Give addSection / addBullet an "as" name to use it as the sectionId / bulletId of later changes in the same call. Returns what was done (with the ids it created) and the outline now.`,
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "The project id." }, ops: { type: "array", items: { type: "object" }, description: "Outline changes, in order (up to 100)." }, organization },
      required: ["project", "ops"],
      additionalProperties: false,
    },
    effect: "write",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, true, "project");
      if (!Array.isArray(args.ops) || !args.ops.length) throw new ToolError("ops must be a list of outline changes.");
      return { data: await callAgentApi(agent, `/agent-api/research/${id}`, "PUT", { ops: args.ops }), targetType: "research_project", targetId: id };
    },
  },
  {
    name: "list_linked_research",
    title: "Research linked to a Big Idea or promo project",
    description:
      "The research projects linked to one Big Idea (idea) or one promo project (promo_project) that you may open: id, name, card and source counts, owner_only and your access. Research linked to a Big Idea whose copy platform is not sent yet is owner-only: it is listed only when you act for the idea's owner. Read one with get_research_project (its links show there too).",
    inputSchema: {
      type: "object",
      properties: { idea: { type: "string", description: "A Big Idea id (yours)." }, promo_project: { type: "string", description: "A promo project id." }, organization },
      additionalProperties: false,
    },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const idea = (str(args, "idea", 40) ?? "").trim().toLowerCase();
      const project = (str(args, "promo_project", 40) ?? "").trim().toLowerCase();
      if (!UUID.test(idea) && !UUID.test(project)) throw new ToolError("Send idea or promo_project (an id).");
      const agent = await bridgeAgent(ctx, { ...args, brand: undefined }, false);
      const db = tenantDb(agent.organizationId);
      // The record's own brand (an idea's text is never read here). An idea is private: only one the acting user owns.
      const row = UUID.test(idea) ? await db.copyIdea.findFirst({ where: { id: idea, ownerId: agent.userId, deletedAt: null }, select: { brandId: true } }) : await db.promoProject.findFirst({ where: { id: project, deletedAt: null }, select: { brandId: true } });
      if (!row || (!agent.anyBrand && !ctx.brands.some((b) => b.id === row.brandId))) throw new ToolError("Nothing with that id you can work on.");
      const query = UUID.test(idea) ? `idea=${idea}` : `promo_project=${project}`;
      return { data: await callAgentApi({ ...agent, brandId: row.brandId }, `/agent-api/research/linked?${query}`), targetType: UUID.test(idea) ? "copy_idea" : "promo_project", targetId: UUID.test(idea) ? idea : project };
    },
  },
  {
    name: "link_research",
    title: "Link a research project to a Big Idea or promo project",
    description:
      "Link a research project (project) to one of your own Big Ideas (idea) and/or a promo project in its brand (promo_project), by id, as the research's \"Linked to\" settings do. Only the research's owner links it to their own idea; research linked to an idea with no promo project yet is owner-only (no admins, shares, public link or Brain) until the idea's copy platform is sent, when it moves to the new promo project. Linking a promo project lets everyone who can open that project read the research. To unlink use unlink_research.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "The research project id." }, idea: { type: "string", description: "A Big Idea id (your own)." }, promo_project: { type: "string", description: "A promo project id in the research's brand." }, organization },
      required: ["project"],
      additionalProperties: false,
    },
    effect: "write",
    permission: "research.write",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, true, "project");
      const body: Record<string, string> = {};
      for (const key of ["idea", "promo_project"]) {
        const value = (str(args, key, 40) ?? "").trim().toLowerCase();
        if (value && !UUID.test(value)) throw new ToolError(`${key} must be an id.`);
        if (value) body[key] = value;
      }
      if (!Object.keys(body).length) throw new ToolError("Send idea and/or promo_project.");
      return { data: await callAgentApi(agent, `/agent-api/research/${id}`, "PATCH", body), targetType: "research_project", targetId: id };
    },
  },
  {
    name: "unlink_research",
    title: "Unlink a research project from its Big Idea or promo project",
    description:
      "Take a research project (project) off its Big Idea (which: idea, owner only) or its promo project (which: promo_project). The research itself is kept. Unlinking the promo project of research that still has a Big Idea makes it owner-only again.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "The research project id." }, which: { type: "string", enum: ["idea", "promo_project"] }, organization },
      required: ["project", "which"],
      additionalProperties: false,
    },
    effect: "delete",
    permission: "research.write",
    undo: "link_research",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, id } = await recordAgent(ctx, args, true, "project");
      const which = oneOf(args, "which", ["idea", "promo_project"] as const);
      if (!which) throw new ToolError("which must be idea or promo_project.");
      return { data: await callAgentApi(agent, `/agent-api/research/${id}`, "PATCH", { [which]: null }), targetType: "research_project", targetId: id };
    },
  },
];
