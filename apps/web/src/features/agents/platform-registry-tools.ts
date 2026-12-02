import { appendPlatformAudit } from "@pubcommand/db";
import { LIST_CATEGORIES, isOneOf } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { saveRegistryList } from "../ispy/registry-save";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { editBrand, editGuru, editPublicationIdentity, editPublisher, setGuruPublicationRole, type EditResult } from "../publications/edit";
import { isGuruRole } from "../publications/guru-roles";
import { clearRegistryCache } from "../promo-model/registry-links";
import type { AgentContext } from "./context";
import { reasonOf } from "./platform-org-tools";
import { ToolError, UUID, str, strings, type Tool } from "./tool-kit";

/**
 * The Publications registry for platform agents with "Can make admin changes": rename publishers, brands,
 * publications and gurus, set their aliases, pub codes and funnels, add and edit lists, and link or unlink gurus and
 * publications. Each tool runs the console's own edit code (features/publications/edit.ts, features/ispy/registry-save.ts),
 * so a rename keeps the old name as an alias, pub codes stay unique per publisher, Publication Setup and the Brain
 * follow, and the record's own audit is written; every call also writes `agents.admin.registry.*` with the reason.
 * Find ids with ispy_registry. Deleting and merging records stay with registry_merge_publishers and staff.
 */

const admin = (ctx: AgentContext) => ctx.scope === "platform" && ctx.allowAdminActions;
const FUNNELS = ["front_end", "back_end"] as const;
const KINDS = ["EDITORIAL", "DEDICATED"] as const;

function id(args: Record<string, unknown>, key: string): string {
  const value = (str(args, key, 60) ?? "").trim().toLowerCase();
  if (!UUID.test(value)) throw new ToolError(`${key} must be the record's id (find it with ispy_registry).`);
  return value;
}

function done(result: EditResult): string {
  if (!result.ok) throw new ToolError(result.error);
  return result.notice;
}

async function logged(ctx: AgentContext, action: string, targetType: string, targetId: string, reason: string, metadata: Record<string, unknown> = {}) {
  await appendPlatformAudit({ actorId: ctx.agent.userId, action: `agents.admin.registry.${action}`, targetType, targetId, metadata: { reason, agentId: ctx.agent.id, ...metadata } });
}

const reason = { type: "string", description: "Why (goes in the platform audit log)." };
const aliasProp = { type: "array", items: { type: "string" }, description: "Replaces the aliases. A rename keeps the old name as an alias anyway." };

export const PLATFORM_REGISTRY_TOOLS: Tool[] = [
  {
    name: "registry_update_publisher",
    title: "Edit a registry publisher",
    description: "Rename a publisher in the Publications registry and/or set its aliases, type and email domains, exactly as its console profile does (the old name stays an alias). Send only what changes. Find the id with ispy_registry. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { publisher_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, type: { type: "string", description: "PUBLISHER, GROUP or AFFILIATE (a publisher linked to an organization stays a publisher)." }, domains: { type: "array", items: { type: "string" } }, reason },
      required: ["publisher_id", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const publisherId = id(args, "publisher_id");
      const p = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { id: publisherId, deletedAt: null }, select: { name: true, aliases: true, type: true, domains: true, notes: true } }));
      if (!p) throw new ToolError("No live publisher with that id.");
      const notice = done(
        await editPublisher(ctx.agent.userId, publisherId, {
          name: str(args, "name", 200) ?? p.name,
          aliases: strings(args, "aliases") ?? p.aliases,
          type: str(args, "type", 20) ?? p.type,
          domains: strings(args, "domains") ?? p.domains,
          notes: p.notes ?? "",
        }),
      );
      await logged(ctx, "publisher_updated", "ispy_publisher", publisherId, why, { from: p.name });
      return { data: { id: publisherId, message: notice }, targetType: "ispy_publisher", targetId: publisherId };
    },
  },
  {
    name: "registry_update_brand",
    title: "Edit a registry brand",
    description: "Rename a brand (franchise) in the Publications registry and/or set its aliases, as its console profile does. The old name stays an alias, and a linked PubCommand brand takes the new name. Find the id with ispy_registry. Needs a reason.",
    inputSchema: { type: "object", properties: { brand_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, reason }, required: ["brand_id", "reason"], additionalProperties: false },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const brandId = id(args, "brand_id");
      const b = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id: brandId, deletedAt: null }, select: { name: true, aliases: true } }));
      if (!b) throw new ToolError("No live registry brand with that id.");
      const notice = done(await editBrand(ctx.agent.userId, brandId, { name: str(args, "name", 200) ?? b.name, aliases: strings(args, "aliases") ?? b.aliases }));
      await logged(ctx, "brand_updated", "ispy_brand", brandId, why, { from: b.name });
      return { data: { id: brandId, message: notice }, targetType: "ispy_brand", targetId: brandId };
    },
  },
  {
    name: "registry_update_publication",
    title: "Edit a registry publication",
    description:
      'Rename a publication in the Publications registry and/or set its aliases, pub code ("" clears it; unique per publisher) and funnel (front_end, back_end, "" clears it), as its console profile does. The old name stays an alias, and its Publication Setup record takes the new name and code. Send only what changes. Find the id with ispy_registry. Needs a reason.',
    inputSchema: {
      type: "object",
      properties: { publication_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, pub_code: { type: "string" }, funnel: { type: "string", enum: [...FUNNELS, ""] }, reason },
      required: ["publication_id", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const publicationId = id(args, "publication_id");
      const p = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { id: publicationId, deletedAt: null }, select: { name: true, aliases: true, code: true, funnel: true } }));
      if (!p) throw new ToolError("No live publication with that id.");
      const funnel = args.funnel === undefined ? (p.funnel ?? "") : String(args.funnel);
      if (funnel && !(FUNNELS as readonly string[]).includes(funnel)) throw new ToolError('funnel must be front_end, back_end or "".');
      const notice = done(
        await editPublicationIdentity(ctx.agent.userId, publicationId, {
          name: str(args, "name", 200) ?? p.name,
          aliases: strings(args, "aliases") ?? p.aliases,
          code: args.pub_code === undefined ? (p.code ?? "") : (str(args, "pub_code", 40) ?? ""),
          funnel,
        }),
      );
      scheduleRecordNotes("ispy_publication", publicationId);
      await logged(ctx, "publication_updated", "ispy_publication", publicationId, why, { from: p.name });
      return { data: { id: publicationId, message: notice }, targetType: "ispy_publication", targetId: publicationId };
    },
  },
  {
    name: "registry_update_guru",
    title: "Edit a registry guru",
    description: "Rename a guru in the Publications registry and/or set their aliases, as their console profile does. The old name stays an alias, and Publication Setup editors who are this guru take the new name. Find the id with ispy_registry. Needs a reason.",
    inputSchema: { type: "object", properties: { guru_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, reason }, required: ["guru_id", "reason"], additionalProperties: false },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const guruId = id(args, "guru_id");
      const g = await ispyDb((tx) => tx.ispyGuru.findUnique({ where: { id: guruId }, select: { name: true, aliases: true } }));
      if (!g) throw new ToolError("No guru with that id.");
      const notice = done(await editGuru(ctx.agent.userId, guruId, { name: str(args, "name", 200) ?? g.name, aliases: strings(args, "aliases") ?? g.aliases }));
      scheduleRecordNotes("ispy_guru", guruId);
      await logged(ctx, "guru_updated", "ispy_guru", guruId, why, { from: g.name });
      return { data: { id: guruId, message: notice }, targetType: "ispy_guru", targetId: guruId };
    },
  },
  {
    name: "registry_save_list",
    title: "Add or edit a registry list",
    description:
      "Add a mailing list under a registry publication, or edit one (pass list_id): name, kind (EDITORIAL or DEDICATED), category (FREE_EDITORIAL, PAID_EDITORIAL, HOTLIST, MARKETING_FILE…) and synonyms (other names it goes by; replaces them). A new list is refused when the publication already has a list with that name or synonym. Same save as Console → Publications. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: {
        list_id: { type: "string", description: "Edit this list. Leave out to add a new one." },
        publication_id: { type: "string", description: "The publication (required for a new list; to move a list, give another publication)." },
        name: { type: "string" },
        kind: { type: "string", enum: [...KINDS] },
        category: { type: "string", enum: [...LIST_CATEGORIES] },
        synonyms: { type: "array", items: { type: "string" } },
        reason,
      },
      required: ["reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const listId = args.list_id === undefined ? null : id(args, "list_id");
      const before = listId ? await ispyDb((tx) => tx.ispyList.findFirst({ where: { id: listId, deletedAt: null }, select: { name: true, kind: true, category: true, synonyms: true, publicationId: true } })) : null;
      if (listId && !before) throw new ToolError("No live list with that id.");
      const publicationId = args.publication_id === undefined ? before?.publicationId : id(args, "publication_id");
      if (!publicationId) throw new ToolError("publication_id is required for a new list.");
      const kind = str(args, "kind", 20) ?? before?.kind ?? "EDITORIAL";
      if (!(KINDS as readonly string[]).includes(kind)) throw new ToolError("kind must be EDITORIAL or DEDICATED.");
      const category = str(args, "category", 40) ?? before?.category ?? "FREE_EDITORIAL";
      if (!isOneOf(LIST_CATEGORIES, category)) throw new ToolError(`category must be one of ${LIST_CATEGORIES.join(", ")}.`);
      const name = str(args, "name", 200) ?? before?.name ?? "";
      const saved = await saveRegistryList({ id: listId, publicationId, name, kind: kind as (typeof KINDS)[number], category, synonyms: strings(args, "synonyms") ?? before?.synonyms ?? [], via: "ai_agent" }, ctx.agent.userId);
      if (!saved.ok) throw new ToolError(saved.error);
      await logged(ctx, listId ? "list_updated" : "list_created", "ispy_list", saved.id, why, { publicationId });
      return { data: { id: saved.id, message: listId ? `${name} saved.` : `${name} added.` }, targetType: "ispy_list", targetId: saved.id };
    },
  },
  {
    name: "registry_link_guru",
    title: "Link a guru to a publication",
    description: "Put a guru on a registry publication as editor or contributor (or change their role there), as Console → Publications → Manage gurus does. A link set this way is staff-set, so the auto-map job never changes it. Needs a reason.",
    inputSchema: { type: "object", properties: { guru_id: { type: "string" }, publication_id: { type: "string" }, role: { type: "string", enum: ["editor", "contributor"] }, reason }, required: ["guru_id", "publication_id", "reason"], additionalProperties: false },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const guruId = id(args, "guru_id");
      const publicationId = id(args, "publication_id");
      const role = str(args, "role", 20) ?? "editor";
      if (!isGuruRole(role)) throw new ToolError("role must be editor or contributor.");
      const [guru, publication, link] = await ispyDb((tx) =>
        Promise.all([
          tx.ispyGuru.findUnique({ where: { id: guruId }, select: { name: true } }),
          tx.ispyPublication.findFirst({ where: { id: publicationId, deletedAt: null }, select: { name: true } }),
          tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: { guruId, publicationId } }, select: { role: true } }),
        ]),
      );
      if (!guru) throw new ToolError("No guru with that id.");
      if (!publication) throw new ToolError("No live publication with that id.");
      let message: string;
      if (link) {
        message = done(await setGuruPublicationRole(ctx.agent.userId, guruId, publicationId, role));
      } else {
        await ispyDb((tx) => tx.ispyGuruPublication.create({ data: { guruId, publicationId, role, source: "staff" } }));
        clearRegistryCache();
        await appendPlatformAudit({ actorId: ctx.agent.userId, action: "ispy.guru.linked", targetType: "ispy_guru", targetId: guruId, metadata: { publicationId, role, via: "ai_agent" } });
        message = `${guru.name} is now ${role} on ${publication.name}.`;
      }
      scheduleRecordNotes("ispy_guru", guruId);
      scheduleRecordNotes("ispy_publication", publicationId);
      await logged(ctx, "guru_linked", "ispy_guru", guruId, why, { publicationId, role });
      return { data: { message }, targetType: "ispy_guru", targetId: guruId };
    },
  },
  {
    name: "registry_unlink_guru",
    title: "Take a guru off a publication",
    description: "Remove a guru's link to a registry publication (the guru and the publication stay), as Manage gurus does. Needs a reason.",
    inputSchema: { type: "object", properties: { guru_id: { type: "string" }, publication_id: { type: "string" }, reason }, required: ["guru_id", "publication_id", "reason"], additionalProperties: false },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const guruId = id(args, "guru_id");
      const publicationId = id(args, "publication_id");
      const removed = await ispyDb((tx) => tx.ispyGuruPublication.deleteMany({ where: { guruId, publicationId } }));
      if (!removed.count) throw new ToolError("That guru is not on that publication.");
      clearRegistryCache();
      await appendPlatformAudit({ actorId: ctx.agent.userId, action: "ispy.guru.unlinked", targetType: "ispy_guru", targetId: guruId, metadata: { publicationId, via: "ai_agent" } });
      scheduleRecordNotes("ispy_guru", guruId);
      scheduleRecordNotes("ispy_publication", publicationId);
      await logged(ctx, "guru_unlinked", "ispy_guru", guruId, why, { publicationId });
      return { data: { message: "Guru unlinked." }, targetType: "ispy_guru", targetId: guruId };
    },
  },
];
