import { appendPlatformAudit } from "@pubcommand/db";
import { LIST_CATEGORIES, isOneOf } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { saveRegistryList, saveRegistryPublication } from "../ispy/registry-save";
import { saveRegistryBrand, saveRegistryGuru } from "../ispy/registry-records";
import { warningText } from "../ispy/setup-sync";
import { bulkRemove, undoBulkRemove } from "../publications/bulk";
import { regradePromosOfType, reteachPublicationsOfType } from "../publication-types/regrade";
import { MODEL_GROUPS, sortTypes } from "../publication-types/core";
import { archivePublicationType, createPublicationType, loadPublicationTypes, restorePublicationType, updatePublicationType } from "../publication-types/store";
import { FEEDS } from "../../../../../modules/ispy/index";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { editBrand, editGuru, editPublicationIdentity, editPublisher, setGuruPublicationRole, type EditResult } from "../publications/edit";
import { isGuruRole } from "../publications/guru-roles";
import { duplicateError } from "../publications/quick-add";
import { clearRegistryCache } from "../promo-model/registry-links";
import type { AgentContext } from "./context";
import { reasonOf } from "./platform-org-tools";
import { ToolError, UUID, str, strings, type Tool } from "./tool-kit";

/**
 * The Publications registry for Platform Admin agents: rename publishers, brands,
 * publications and gurus, set their aliases, pub codes and funnels, add and edit lists, and link or unlink gurus and
 * publications. Each tool runs the console's own edit code (features/publications/edit.ts, features/ispy/registry-save.ts),
 * so a rename keeps the old name as an alias, pub codes stay unique per publisher, Publication Setup and the Brain
 * follow, and the record's own audit is written; every call also writes `agents.admin.registry.*` with the reason.
 * Find ids with ispy_registry. Deleting and merging records stay with registry_merge_publishers and staff.
 */

/** Platform-only tools; the level gate (tools.ts) checks the effect. */
const admin = (ctx: AgentContext) => ctx.scope === "platform";
const platform = (ctx: AgentContext) => ctx.scope === "platform";
const optionalId = (args: Record<string, unknown>, key: string): string | null => (args[key] === undefined || args[key] === null || args[key] === "" ? null : id(args, key));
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
const typeProp = { type: "string", description: 'A publication type key or name from list_publication_types (e.g. free, pro, front_end, back_end); "" clears it.' };
const aliasProp = { type: "array", items: { type: "string" }, description: "Replaces the aliases. A rename keeps the old name as an alias anyway." };

const EDIT_TOOLS: Tool[] = [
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
    effect: "admin",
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
    description: "Rename a brand (franchise) in the Publications registry, set its aliases and/or link it to a PubCommand brand (linked_brand_id), as its console profile does. The old name stays an alias, and a linked PubCommand brand takes the new name. Find the id with ispy_registry. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { brand_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, linked_brand_id: { type: "string", description: 'The PubCommand brand (id) this registry brand is: one of its publisher\'s organization\'s brands. "" unlinks it.' }, reason },
      required: ["brand_id", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const brandId = id(args, "brand_id");
      const b = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id: brandId, deletedAt: null }, select: { name: true, aliases: true } }));
      if (!b) throw new ToolError("No live registry brand with that id.");
      const link = args.linked_brand_id === undefined ? {} : { linkedBrandId: String(args.linked_brand_id ?? "").trim() };
      const notice = done(await editBrand(ctx.agent.userId, brandId, { name: str(args, "name", 200) ?? b.name, aliases: strings(args, "aliases") ?? b.aliases, ...link }));
      await logged(ctx, "brand_updated", "ispy_brand", brandId, why, { from: b.name });
      return { data: { id: brandId, message: notice }, targetType: "ispy_brand", targetId: brandId };
    },
  },
  {
    name: "registry_update_publication",
    title: "Edit a registry publication",
    description:
      'Rename a publication in the Publications registry and/or set its aliases, pub code ("" clears it; unique per publisher) and publication type (a key or name from list_publication_types, e.g. free, pro, front_end; "" clears it), as its console profile does. The old name stays an alias, and its Publication Setup record takes the new name and code. Send only what changes. To move it to another publisher or brand, or link its Publication Setup record, use registry_move_publication. Find the id with ispy_registry. Needs a reason.',
    inputSchema: {
      type: "object",
      properties: { publication_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, pub_code: { type: "string" }, type: typeProp, reason },
      required: ["publication_id", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const publicationId = id(args, "publication_id");
      const p = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { id: publicationId, deletedAt: null }, select: { name: true, aliases: true, code: true, funnel: true } }));
      if (!p) throw new ToolError("No live publication with that id.");
      // Checked against Console → Admin Settings → Publication types by the console's own save.
      const funnel = args.type === undefined ? (p.funnel ?? "") : String(args.type);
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
    effect: "admin",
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
      "Add a mailing list under a registry publication, or edit one (pass list_id): name, kind (EDITORIAL or DEDICATED), category (FREE_EDITORIAL, PAID_EDITORIAL, HOTLIST, MARKETING_FILE…) and synonyms (other names it goes by; replaces them). A new list is refused when the publication already has a list with that name or synonym. A list's editorial and dedicated pub codes come from its publication's Publication Setup record (link it with registry_move_publication record_id). Same save as Console → Publications. Needs a reason.",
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
    effect: "admin",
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
    effect: "admin",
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
    effect: "admin",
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

const MORE_TOOLS: Tool[] = [
  {
    name: "registry_create_publication",
    title: "Add a registry publication",
    description:
      "Add a publication to the Publications registry under a publisher (publisher_id), optionally in one of its registry brands (brand_id), with aliases, pub code and publication type, exactly as Console → Publications does. Or give record_id (a Publication Setup record) and it goes under that organization's publisher and brand, and its lists carry the record's codes. Refused when the publisher already has a publication with that name or alias, or the pub code. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { publisher_id: { type: "string" }, brand_id: { type: "string" }, record_id: { type: "string", description: "A Publication Setup record (calendar publication) id to link." }, name: { type: "string" }, aliases: aliasProp, pub_code: { type: "string" }, type: typeProp, reason },
      required: ["name", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const name = (str(args, "name", 200) ?? "").replace(/\s+/g, " ").trim();
      if (!name) throw new ToolError("name is required.");
      const publisherId = optionalId(args, "publisher_id");
      const recordId = optionalId(args, "record_id");
      if (!publisherId && !recordId) throw new ToolError("Give publisher_id (or record_id).");
      const aliases = strings(args, "aliases") ?? [];
      if (publisherId) {
        const duplicate = await duplicateError("publication", [name, ...aliases], { publisherId });
        if (duplicate) throw new ToolError(duplicate);
      }
      const saved = await saveRegistryPublication(
        { id: null, name, recordId, publisherId, brandId: optionalId(args, "brand_id"), aliases, code: str(args, "pub_code", 40) || null, ...(args.type !== undefined ? { funnel: String(args.type) || null } : {}), via: "ai_agent" },
        ctx.agent.userId,
      );
      if (!saved.ok) throw new ToolError(saved.error);
      await logged(ctx, "publication_created", "ispy_publication", saved.id, why, { publisherId, recordId });
      return { data: { id: saved.id, message: [`${name} added.`, ...saved.notices, ...warningText(saved.warnings)].join(" ") }, targetType: "ispy_publication", targetId: saved.id };
    },
  },
  {
    name: "registry_move_publication",
    title: "Move a registry publication",
    description:
      "Move a publication to another publisher (publisher_id) and/or registry brand (brand_id; \"\" for none), or link it to its Publication Setup record (record_id, which also sets its publisher and brand), as the console's publication form does. Its lists, mail, inboxes, routing rules and linked promos follow it. A publication linked to a Publication Setup record stays under that organization's publisher. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { publication_id: { type: "string" }, publisher_id: { type: "string" }, brand_id: { type: "string" }, record_id: { type: "string" }, reason },
      required: ["publication_id", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const publicationId = id(args, "publication_id");
      const p = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { id: publicationId, deletedAt: null }, select: { name: true, aliases: true, publisherId: true, brandId: true, linkedCalendarPublicationId: true } }));
      if (!p) throw new ToolError("No live publication with that id.");
      if (args.publisher_id === undefined && args.brand_id === undefined && args.record_id === undefined) throw new ToolError("Give publisher_id, brand_id or record_id.");
      const publisherId = args.publisher_id === undefined ? p.publisherId : id(args, "publisher_id");
      const brandId = args.brand_id === undefined ? (publisherId === p.publisherId ? p.brandId : null) : optionalId(args, "brand_id");
      const recordId = args.record_id === undefined ? p.linkedCalendarPublicationId : optionalId(args, "record_id");
      if (recordId && args.publisher_id !== undefined && args.record_id === undefined) throw new ToolError("This publication is linked to a Publication Setup record, so it stays under that organization's publisher. Link another record (record_id) instead, or ask staff to unlink it.");
      const saved = await saveRegistryPublication({ id: publicationId, name: p.name, recordId, publisherId, brandId, aliases: p.aliases, via: "ai_agent" }, ctx.agent.userId);
      if (!saved.ok) throw new ToolError(saved.error);
      await logged(ctx, "publication_moved", "ispy_publication", publicationId, why, { fromPublisherId: p.publisherId, publisherId, fromBrandId: p.brandId, brandId, recordId });
      return { data: { id: publicationId, message: [`${p.name} saved.`, ...saved.notices, ...warningText(saved.warnings)].join(" ") }, targetType: "ispy_publication", targetId: publicationId };
    },
  },
  {
    name: "registry_retire_publication",
    title: "Retire a registry publication",
    description:
      "Remove (retire) a publication from the Publications registry, the same removal as the console's Remove: a soft delete, its promos lose the link (they show under Unlinked promo fields), its inboxes are retired. Returns an undo batch id: registry_restore with it brings everything back (within 12 hours). For two records of one publication, merge instead (staff). Needs a reason.",
    inputSchema: { type: "object", properties: { publication_id: { type: "string" }, reason }, required: ["publication_id", "reason"], additionalProperties: false },
    effect: "delete",
    undo: "registry_restore with the returned undo_batch (12 hours)",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const publicationId = id(args, "publication_id");
      const removed = await bulkRemove("publication", [publicationId], ctx.agent.userId);
      if (removed.refused) throw new ToolError(removed.refused);
      if (!removed.removed.length) throw new ToolError(`Not removed: ${removed.skipped[0]?.reason ?? "unknown publication"}.`);
      await logged(ctx, "publication_retired", "ispy_publication", publicationId, why, { batch: removed.batch, promosUnlinked: removed.promosUnlinked });
      return { data: { undo_batch: removed.batch, promos_unlinked: removed.promosUnlinked, inboxes_deleted: removed.inboxesDeleted, message: "Publication retired. registry_restore with undo_batch brings it back." }, targetType: "ispy_publication", targetId: publicationId };
    },
  },
  {
    name: "registry_restore",
    title: "Undo a registry removal",
    description: "Undo a registry_retire_publication by its undo_batch (within 12 hours, by the same agent): the publication, its promo links and inboxes come back. Needs a reason.",
    inputSchema: { type: "object", properties: { undo_batch: { type: "string" }, reason }, required: ["undo_batch", "reason"], additionalProperties: false },
    effect: "delete",
    undo: "registry_retire_publication",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const batch = (str(args, "undo_batch", 60) ?? "").trim();
      const result = await undoBulkRemove(batch, ctx.agent.userId);
      if (!result.ok) throw new ToolError(result.error);
      await appendPlatformAudit({ actorId: ctx.agent.userId, action: "agents.admin.registry.restored", targetType: "ispy_publication", targetId: batch, metadata: { reason: why, agentId: ctx.agent.id, batch } });
      return { data: { message: "Restored.", result } };
    },
  },
  {
    name: "registry_create_brand",
    title: "Add a registry brand",
    description:
      "Add a brand (franchise) under a registry publisher, optionally linked to a PubCommand brand (linked_brand_id, one of the publisher's organization's brands). With none given, a publisher linked to an organization links it to (or makes) that organization's brand, as the console does. Refused when the publisher already has a brand with that name or alias. Needs a reason.",
    inputSchema: { type: "object", properties: { publisher_id: { type: "string" }, name: { type: "string" }, aliases: aliasProp, linked_brand_id: { type: "string" }, reason }, required: ["publisher_id", "name", "reason"], additionalProperties: false },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const saved = await saveRegistryBrand({ id: null, publisherId: id(args, "publisher_id"), name: str(args, "name", 200) ?? "", aliases: strings(args, "aliases") ?? [], linkedBrandId: optionalId(args, "linked_brand_id"), via: "ai_agent" }, ctx.agent.userId);
      if (!saved.ok) throw new ToolError(saved.error);
      await logged(ctx, "brand_created", "ispy_brand", saved.id, why);
      return { data: { id: saved.id, message: saved.notice }, targetType: "ispy_brand", targetId: saved.id };
    },
  },
  {
    name: "registry_create_guru",
    title: "Add a registry guru",
    description:
      "Add a guru to the Publications registry (feed FINPUB or HEALTH; optionally their publisher), as Console → Publications → Manage gurus does. Refused when a guru of that feed already has that name or alias. Then put them on publications with registry_link_guru. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, feed: { type: "string", enum: [...FEEDS] }, publisher_id: { type: "string" }, aliases: aliasProp, notes: { type: "string" }, reason },
      required: ["name", "feed", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const saved = await saveRegistryGuru(
        { id: null, name: str(args, "name", 120) ?? "", feed: str(args, "feed", 20) ?? "", aliases: strings(args, "aliases") ?? [], publisherId: optionalId(args, "publisher_id"), notes: str(args, "notes", 4000)?.trim() || null, isIgnored: false, isSecondaryVoice: false, via: "ai_agent" },
        ctx.agent.userId,
      );
      if (!saved.ok) throw new ToolError(saved.error);
      await logged(ctx, "guru_created", "ispy_guru", saved.id, why);
      return { data: { id: saved.id, message: saved.notice }, targetType: "ispy_guru", targetId: saved.id };
    },
  },
  {
    name: "list_publication_types",
    title: "List publication types",
    description: "The publication types (Console → Admin Settings → Publication types): key, name, how the Promo Model grades it (front_end, back_end, own, none) and whether it is archived. A publication's type is one of these keys.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    effect: "read",
    available: platform,
    run: async () => {
      const types = sortTypes(await loadPublicationTypes({ fresh: true }));
      return { data: { types: types.map((t) => ({ key: t.key, name: t.label, graded_as: t.modelGroup, archived: Boolean(t.archivedAt) })) } };
    },
  },
  {
    name: "save_publication_type",
    title: "Add or change a publication type",
    description:
      "Add a publication type (name, graded_as), or change one (key, plus name and/or graded_as), as Console → Admin Settings → Publication types does. graded_as: front_end or back_end (the Promo Model grades it in that group), own (its own group) or none (not graded). A new grading re-grades the promos of its publications. archive: true takes a type out of the pickers (publications keep it); archive: false brings it back. Front-end and Back-end cannot be archived. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { key: { type: "string", description: "The type to change (leave out to add one)." }, name: { type: "string" }, graded_as: { type: "string", enum: [...MODEL_GROUPS] }, archive: { type: "boolean" }, reason },
      required: ["reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const why = reasonOf(args);
      const key = str(args, "key", 40)?.trim();
      const actor = ctx.agent.userId;
      if (!key) {
        const created = await createPublicationType({ label: args.name, modelGroup: args.graded_as }, actor);
        if (!created.ok) throw new ToolError(created.error);
        await logged(ctx, "publication_type_created", "publication_type", created.key, why);
        return { data: { key: created.key, message: "Publication type added." }, targetType: "publication_type", targetId: created.key };
      }
      const notes: string[] = [];
      if (args.name !== undefined || args.graded_as !== undefined) {
        const current = (await loadPublicationTypes({ fresh: true })).find((t) => t.key === key);
        if (!current) throw new ToolError(`No publication type "${key}". Call list_publication_types.`);
        const updated = await updatePublicationType(key, { label: args.name ?? current.label, ...(args.graded_as !== undefined ? { modelGroup: args.graded_as } : {}) }, actor);
        if (!updated.ok) throw new ToolError(updated.error);
        const regraded = updated.regraded ? await regradePromosOfType(key, actor) : 0;
        if (updated.renamed || updated.regraded) await reteachPublicationsOfType(key, { renamed: updated.renamed });
        notes.push(updated.regraded ? `Saved. ${regraded} promo${regraded === 1 ? "" : "s"} re-graded.` : "Saved.");
      }
      if (args.archive === true) {
        const archived = await archivePublicationType(key, actor);
        if (!archived.ok) throw new ToolError(archived.error);
        notes.push(archived.inUse ? `Archived; ${archived.inUse} publication${archived.inUse === 1 ? "" : "s"} keep it until changed.` : "Archived.");
      } else if (args.archive === false) {
        const restored = await restorePublicationType(key, actor);
        if (!restored.ok) throw new ToolError(restored.error);
        notes.push("Restored.");
      }
      if (!notes.length) throw new ToolError("Nothing to change: give name, graded_as or archive.");
      await logged(ctx, "publication_type_updated", "publication_type", key, why);
      return { data: { key, message: notes.join(" ") }, targetType: "publication_type", targetId: key };
    },
  },
];

export const PLATFORM_REGISTRY_TOOLS: Tool[] = [...EDIT_TOOLS, ...MORE_TOOLS];
