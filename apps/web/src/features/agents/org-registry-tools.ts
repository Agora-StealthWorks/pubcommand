import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { LIST_CATEGORIES } from "../../../../../modules/ispy/index";
import { canManagePublications } from "../../../../../modules/pubsetup/access";
import { ispyDb } from "../ispy/db";
import { saveRegistryList, saveRegistryPublication } from "../ispy/registry-save";
import { warningText } from "../ispy/setup-sync";
import { normalizeName, normalizePubCode } from "../promo-model/registry-core";
import { editPublicationIdentity } from "../publications/edit";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { duplicateError, findExisting } from "../publications/quick-add";
import { parseTypeInput } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { pubSizeReport, type Growth, type PubSizeRow } from "../reporting/pub-sizes";
import { agentCan, pickBrand, scopeFor, type AgentContext } from "./context";
import { platformOrganization } from "./insight-tools";
import { ToolError, UUID, limit, oneOf, str, strings, type Tool } from "./tool-kit";

/**
 * The Publications registry (ispy_publications and their ispy_lists) for ORGANIZATION agents, limited to the records
 * of their own organization, plus Pub Size (list sizes and growth) for those publications.
 *
 * A registry publication belongs to an organization when (ownedWhere):
 * - its publisher is live and linked to the organization (ispy_publishers.linked_organization_id), and
 * - the publication itself is not linked to a different organization (linked_organization_id empty or this one), and
 * - its PubCommand brand (the publication's linked brand, else its registry brand's, else the publisher's; else the
 *   organization's only brand) is one of the organization's brands, or none can be told.
 * Everything else (another organization's records, competitors, unlinked or global records) is refused.
 *
 * Permission: Publication Setup admin rights (pubsetup.manage, canManagePublications) in the publication's brand, the
 * right an organization person needs to manage their publications. A brand-limited agent only sees its brand's.
 * Saves go through the registry's own code (saveRegistryPublication, editPublicationIdentity, saveRegistryList), so
 * duplicate names, aliases and pub codes are refused exactly as in Console → Publications. No delete, merge or move:
 * those stay with PubCommand staff. Platform agents use the console tools instead; they get pub_sizes only.
 */

const VIA = "ai_agent";

// ── ownership ───────────────────────────────────────────────────────────────

/** The registry publications that can belong to an organization (the brand rule is applied after, in resolveBrand). */
export function ownedWhere(organizationId: string): Prisma.IspyPublicationWhereInput {
  return {
    deletedAt: null,
    publisher: { linkedOrganizationId: organizationId, deletedAt: null },
    OR: [{ linkedOrganizationId: null }, { linkedOrganizationId: organizationId }],
  };
}

export const FOREIGN = "foreign" as const;

/**
 * The PubCommand brand a registry publication is in: its own link, else its registry brand's, else its publisher's,
 * else the organization's only brand. FOREIGN when the link points outside the organization (never ours); null when it
 * cannot be told (an organization with several brands and no link).
 */
export function resolveBrand(
  links: { linkedBrandId: string | null; registryBrandLinkedBrandId: string | null; publisherLinkedBrandId: string | null },
  orgBrandIds: readonly string[],
): string | null | typeof FOREIGN {
  const id = links.linkedBrandId ?? links.registryBrandLinkedBrandId ?? links.publisherLinkedBrandId;
  if (id) return orgBrandIds.includes(id) ? id : FOREIGN;
  return orgBrandIds.length === 1 ? orgBrandIds[0]! : null;
}

const pubSelect = {
  id: true,
  name: true,
  aliases: true,
  code: true,
  funnel: true,
  linkedBrandId: true,
  linkedCalendarPublicationId: true,
  publisherId: true,
  brand: { select: { id: true, name: true, linkedBrandId: true } },
  publisher: { select: { id: true, name: true, linkedBrandId: true } },
} satisfies Prisma.IspyPublicationSelect;

export type OwnedPublication = {
  id: string;
  name: string;
  aliases: string[];
  code: string | null;
  funnel: string | null;
  publisher: { id: string; name: string };
  registryBrand: { id: string; name: string } | null;
  /** The PubCommand brand (null: cannot be told). */
  brandId: string | null;
  setupRecordId: string | null;
};

/** Every registry publication of the organization (ownedWhere + the brand rule), by name. */
export async function organizationPublications(organizationId: string, where: Prisma.IspyPublicationWhereInput = {}): Promise<OwnedPublication[]> {
  const [brands, rows] = await Promise.all([
    tenantDb(organizationId).brand.findMany({ select: { id: true } }),
    ispyDb((tx) => tx.ispyPublication.findMany({ where: { AND: [ownedWhere(organizationId), where] }, orderBy: { name: "asc" }, take: 2000, select: pubSelect })),
  ]);
  const brandIds = brands.map((b) => b.id);
  return rows.flatMap((p) => {
    const brandId = resolveBrand({ linkedBrandId: p.linkedBrandId, registryBrandLinkedBrandId: p.brand?.linkedBrandId ?? null, publisherLinkedBrandId: p.publisher.linkedBrandId }, brandIds);
    if (brandId === FOREIGN) return [];
    return [
      {
        id: p.id,
        name: p.name,
        aliases: p.aliases,
        code: p.code,
        funnel: p.funnel,
        publisher: { id: p.publisher.id, name: p.publisher.name },
        registryBrand: p.brand ? { id: p.brand.id, name: p.brand.name } : null,
        brandId,
        setupRecordId: p.linkedCalendarPublicationId,
      },
    ];
  });
}

/** May this agent use a record of this PubCommand brand (null: an organization-wide record) under `check`? */
function mayUse(ctx: AgentContext, brandId: string | null, check: (brandId: string | null) => boolean): boolean {
  if (ctx.subject.membershipBrandId && brandId !== ctx.subject.membershipBrandId) return false;
  if (brandId && !ctx.brands.some((b) => b.id === brandId)) return false;
  return check(brandId);
}

const canManage = (ctx: AgentContext) => (brandId: string | null) => canManagePublications(ctx.subject, scopeFor(ctx, brandId));

const orgAgent = (ctx: AgentContext) => ctx.scope === "organization";

/** Organization agents with Publication Setup admin rights in at least one brand (or organization-wide). */
const managesPublications = (ctx: AgentContext) =>
  orgAgent(ctx) && ctx.subject.entitledModuleIds.includes("pubsetup") && (ctx.brands.some((b) => canManage(ctx)(b.id)) || (!ctx.subject.membershipBrandId && canManage(ctx)(null)));

const NOT_OURS =
  "That publication is not one of your organization's publications in the Publications registry (it belongs to another organization, or to none). Organization agents can only see and change their own organization's publications; PubCommand staff manage the rest in Console → Publications.";

/** Refuse anything that would delete, archive, merge or move a registry record: staff only. */
function refuseDestructive(args: Record<string, unknown>) {
  const asked = Object.keys(args).filter((key) => /^(delete|deleted|remove|removed|archive|archived|merge|merge_into|into|publisher|publisher_id|organization)$/i.test(key));
  if (asked.length) {
    throw new ToolError(
      asked.includes("organization")
        ? "organization is only for platform agents. You work in your own organization."
        : "Deleting, archiving, merging or moving registry records to another publisher is not available to organization agents. Ask PubCommand staff (Console → Publications).",
    );
  }
}

/** The organization's publications this agent may manage. */
async function manageablePublications(ctx: AgentContext, where: Prisma.IspyPublicationWhereInput = {}) {
  if (!orgAgent(ctx)) throw new ToolError("These tools are for organization agents. Platform agents edit the registry with the console tools (Console → Publications).");
  const pubs = await organizationPublications(ctx.organization.id, where);
  return pubs.filter((p) => mayUse(ctx, p.brandId, canManage(ctx)));
}

/** One of the organization's publications, by id, pub code, name or alias; refused clearly when it is not ours. */
async function findOwnPublication(ctx: AgentContext, value: unknown): Promise<OwnedPublication> {
  const wanted = typeof value === "string" ? value.trim().slice(0, 200) : "";
  if (!wanted) throw new ToolError("publication is required (id, pub code, name or alias). Call list_registry_publications.");
  const mine = await manageablePublications(ctx);
  if (UUID.test(wanted)) {
    const hit = mine.find((p) => p.id === wanted.toLowerCase());
    if (hit) return hit;
    const exists = await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: wanted.toLowerCase() }, select: { id: true } }));
    throw new ToolError(exists ? NOT_OURS : "No publication with that id. Call list_registry_publications.");
  }
  const code = normalizePubCode(wanted);
  const key = normalizeName(wanted);
  const byCode = mine.filter((p) => p.code && p.code === code);
  const byName = mine.filter((p) => [p.name, ...p.aliases].some((n) => normalizeName(n) === key));
  const hits = byCode.length ? byCode : byName;
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) throw new ToolError(`"${wanted}" matches ${hits.length} of your publications (${hits.map((p) => `${p.name} ${p.code ?? ""}`.trim()).join(", ")}). Use its id.`);
  throw new ToolError(`No publication "${wanted}" among your organization's publications in the Publications registry. Call list_registry_publications. ${NOT_OURS.split(". ").slice(1).join(". ")}`);
}

/** The organization's own registry publisher (not a group or an affiliate), where new publications go. */
async function ownPublisher(organizationId: string) {
  const publisher = await ispyDb((tx) =>
    tx.ispyPublisher.findFirst({ where: { linkedOrganizationId: organizationId, deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
  );
  if (!publisher) throw new ToolError("Your organization is not linked to a publisher in the Publications registry yet, so publications cannot be added here. PubCommand staff link it (Console → Organizations → your organization → Publisher).");
  return publisher;
}

const brandName = (ctx: AgentContext, brandId: string | null) => (brandId ? (ctx.brands.find((b) => b.id === brandId)?.name ?? null) : null);

function publicationJson(ctx: AgentContext, p: OwnedPublication) {
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    pub_code: p.code,
    funnel: p.funnel,
    brand: brandName(ctx, p.brandId),
    registry_brand: p.registryBrand?.name ?? null,
    publisher: p.publisher.name,
    in_publication_setup: Boolean(p.setupRecordId),
  };
}

/**
 * A publication type argument (the `funnel` field): a type's key or name from Console → Admin Settings → Publication
 * types (front_end, back_end, pro, "Pro"…), or "" / "none" to clear it; undefined when not sent. `current` (the
 * publication's stored type) stays valid even when that type is archived.
 */
async function funnelArg(args: Record<string, unknown>, current?: string | null): Promise<string | null | undefined> {
  if (args.funnel === undefined) return undefined;
  const value = (str(args, "funnel", 80) ?? "").trim();
  if (!value || value.toLowerCase() === "none") return null;
  const parsed = parseTypeInput(await loadPublicationTypes(), value, current);
  if ("error" in parsed) throw new ToolError(`${parsed.error} Send "" to clear it.`);
  return parsed.key;
}

const FUNNEL_HELP = "The publication type: a key or name from the site-wide list (front_end, back_end, pro…; get_registry_publication and list_registry_publications show each publication's).";

/** One of the organization's lists (under a publication this agent may manage). */
async function findOwnList(ctx: AgentContext, listId: string) {
  const list = await ispyDb((tx) => tx.ispyList.findFirst({ where: { id: listId, deletedAt: null }, select: { id: true, name: true, kind: true, category: true, synonyms: true, publicationId: true } }));
  if (!list) throw new ToolError("No list with that id. Call get_registry_publication for a publication's lists.");
  const pub = list.publicationId ? (await manageablePublications(ctx, { id: list.publicationId }))[0] : undefined;
  if (!pub) throw new ToolError("That list is not under one of your organization's publications. Organization agents can only change their own organization's lists.");
  return { list, pub };
}

const KINDS = ["EDITORIAL", "DEDICATED"] as const;

const listFields = {
  name: { type: "string", description: "The list's name (as the mail's sender name reads, e.g. \"The Oxford Income Letter\")." },
  kind: { type: "string", enum: [...KINDS], description: "EDITORIAL (the publication's own issues, default) or DEDICATED (sponsored sends)." },
  category: { type: "string", enum: [...LIST_CATEGORIES], description: "The list type. Default FREE_EDITORIAL." },
  synonyms: { type: "array", items: { type: "string" }, description: "Other names the list goes by (replaces the stored ones)." },
};

const orgAudit = (ctx: AgentContext, action: string, targetType: string, targetId: string, metadata: Prisma.InputJsonValue) =>
  appendOrgAudit(ctx.organization.id, { actorId: ctx.agent.userId, action, targetType, targetId, metadata });

// ── tools ───────────────────────────────────────────────────────────────────

const REGISTRY_TOOLS: Tool[] = [
  {
    name: "list_registry_publications",
    title: "List your registry publications",
    description:
      "Your organization's publications in the Publications registry (the one record of each publication: name, aliases, pub code, publication type (funnel: front_end, back_end, pro…), brand, publisher). Only your own organization's; other organizations' and unlinked records are never shown. Publication Setup details (descriptions, offers…) are in list_publications / get_publication.",
    inputSchema: { type: "object", properties: { search: { type: "string", description: "Words in the name, an alias or the pub code." } }, additionalProperties: false },
    effect: "read",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      const search = normalizeName(str(args, "search", 100) ?? "");
      const code = normalizePubCode(str(args, "search", 100) ?? "");
      const pubs = (await manageablePublications(ctx)).filter((p) => !search || (code && p.code?.includes(code)) || [p.name, ...p.aliases].some((n) => normalizeName(n).includes(search)));
      return { data: { organization: ctx.organization.name, publications: pubs.map((p) => publicationJson(ctx, p)) } };
    },
  },
  {
    name: "get_registry_publication",
    title: "Get a registry publication",
    description: "One of your organization's registry publications with its lists (editorial and dedicated) and gurus.",
    inputSchema: { type: "object", properties: { publication: { type: "string", description: "Id, pub code, name or alias." } }, required: ["publication"], additionalProperties: false },
    effect: "read",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      const p = await findOwnPublication(ctx, args.publication);
      const [lists, gurus] = await ispyDb((tx) =>
        Promise.all([
          tx.ispyList.findMany({ where: { publicationId: p.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, kind: true, category: true, synonyms: true, isIgnored: true, editorialPubCode: true, dedicatedPubCode: true } }),
          tx.ispyGuruPublication.findMany({ where: { publicationId: p.id }, select: { role: true, guru: { select: { id: true, name: true } } } }),
        ]),
      );
      return {
        data: {
          ...publicationJson(ctx, p),
          lists: lists.map((l) => ({ id: l.id, name: l.name, kind: l.kind, category: l.category, synonyms: l.synonyms, ignored: l.isIgnored, pub_code: l.kind === "DEDICATED" ? l.dedicatedPubCode : l.editorialPubCode })),
          gurus: gurus.map((g) => ({ id: g.guru.id, name: g.guru.name, role: g.role })),
        },
        targetType: "ispy_publication",
        targetId: p.id,
      };
    },
  },
  {
    name: "create_registry_publication",
    title: "Add a publication to the registry",
    description:
      "Add a publication to your organization's publisher in the Publications registry. Refused when your publisher already has a publication with that name or alias (open it instead), or when the pub code is taken under your publisher. It also gets its Publication Setup record (wiki) when it has a pub code and a brand.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        pub_code: { type: "string", description: "The pub code (letters and digits, e.g. XAI). Unique under your publisher." },
        funnel: { type: "string", description: FUNNEL_HELP },
        brand: { type: "string", description: "Brand id, slug or name (see list_brands). Default: your first brand." },
      },
      required: ["name"],
      additionalProperties: false,
    },
    effect: "admin",
    permission: "pubsetup.manage",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      if (!orgAgent(ctx)) throw new ToolError("These tools are for organization agents.");
      const name = (str(args, "name", 200) ?? "").replace(/\s+/g, " ").trim();
      if (!name) throw new ToolError("name is required.");
      const brand = pickBrand(ctx, args.brand);
      if (!brand) throw new ToolError(args.brand ? "No brand by that name you can work in. Call list_brands." : "This organization has no brands yet.");
      if (!mayUse(ctx, brand.id, canManage(ctx))) throw new ToolError("You do not have permission for that (pubsetup.manage, an admin right) in that brand. Ask an admin to change your access in AI Agents MCP.");
      const publisher = await ownPublisher(ctx.organization.id);
      // No duplicates: the same check as Console → Publications' create forms, over every publisher of the organization.
      const owners = await ispyDb((tx) => tx.ispyPublisher.findMany({ where: { linkedOrganizationId: ctx.organization.id, deletedAt: null }, select: { id: true } }));
      for (const owner of owners) {
        const duplicate = await duplicateError("publication", [name], { publisherId: owner.id });
        if (duplicate) throw new ToolError(duplicate);
      }
      const registryBrand = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { publisherId: publisher.id, linkedBrandId: brand.id, deletedAt: null }, select: { id: true } }));
      const code = str(args, "pub_code", 40)?.trim();
      const codeClash = await codeUsedElsewhere(ctx.organization.id, code, null);
      if (codeClash) throw new ToolError(codeClash);
      const saved = await saveRegistryPublication(
        { id: null, name, recordId: null, publisherId: publisher.id, brandId: registryBrand?.id ?? null, aliases: [], code: code || null, funnel: (await funnelArg(args)) ?? null, via: VIA },
        ctx.agent.userId,
      );
      if (!saved.ok) throw new ToolError(saved.error);
      await orgAudit(ctx, "ispy.publication.created", "ispy_publication", saved.id, { via: VIA, agentId: ctx.agent.id, publisherId: publisher.id, code: normalizePubCode(code) || null });
      const notes = [...saved.notices, ...warningText(saved.warnings)];
      if (!registryBrand) notes.push(`No registry brand is linked to ${brand.name} yet, so it was added under ${publisher.name} without a brand.`);
      return { data: { id: saved.id, name, publisher: publisher.name, message: [`${name} added to the Publications registry.`, ...notes].join(" ") }, targetType: "ispy_publication", targetId: saved.id };
    },
  },
  {
    name: "update_registry_publication",
    title: "Update a registry publication",
    description:
      "Change one of your organization's registry publications: name (the old name is kept as an alias), aliases (replaces them), pub code (\"\" clears it) and funnel, its publication type (front_end, back_end, pro or another type's key or name; \"\" clears it). Send only what changes. Its Publication Setup record takes the new name and code. No delete, archive or merge (staff only).",
    inputSchema: {
      type: "object",
      properties: {
        publication: { type: "string", description: "Id, pub code, name or alias." },
        name: { type: "string" },
        aliases: { type: "array", items: { type: "string" } },
        pub_code: { type: "string" },
        funnel: { type: "string", description: `${FUNNEL_HELP} "" clears it.` },
      },
      required: ["publication"],
      additionalProperties: false,
    },
    effect: "admin",
    permission: "pubsetup.manage",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      const p = await findOwnPublication(ctx, args.publication);
      const name = args.name === undefined ? p.name : (str(args, "name", 200) ?? "").replace(/\s+/g, " ").trim();
      if (!name) throw new ToolError("name cannot be empty.");
      const aliases = strings(args, "aliases") ?? p.aliases;
      // A new name or alias that is another publication of the publisher: refused (Merge is for staff).
      // Checked over every publisher of the organization, as on create.
      for (const publisherId of await orgPublisherIds(ctx.organization.id)) {
        for (const candidate of [name, ...aliases]) {
          const hit = await findExisting("publication", candidate, { publisherId });
          if (hit && hit.id !== p.id) throw new ToolError(`The publication ${hit.name} already goes by "${candidate}". Two records for one publication must be merged by PubCommand staff.`);
        }
      }
      const code = args.pub_code === undefined ? (p.code ?? "") : (str(args, "pub_code", 40) ?? "");
      const codeClash = await codeUsedElsewhere(ctx.organization.id, code, p.id);
      if (codeClash) throw new ToolError(codeClash);
      const funnel = await funnelArg(args, p.funnel);
      const result = await editPublicationIdentity(ctx.agent.userId, p.id, {
        name,
        aliases,
        code,
        funnel: funnel === undefined ? (p.funnel ?? "") : (funnel ?? ""),
      });
      if (!result.ok) throw new ToolError(result.error);
      await orgAudit(ctx, "ispy.publication.updated", "ispy_publication", p.id, { via: VIA, agentId: ctx.agent.id, code: normalizePubCode(code) || null });
      scheduleRecordNotes("ispy_publication", p.id);
      return { data: { id: p.id, name, message: result.notice }, targetType: "ispy_publication", targetId: p.id };
    },
  },
  {
    name: "create_registry_list",
    title: "Add a list to a registry publication",
    description: "Add a mailing list (editorial or dedicated) under one of your organization's registry publications. Refused when the publication already has a list with that name or synonym.",
    inputSchema: { type: "object", properties: { publication: { type: "string", description: "Id, pub code, name or alias." }, ...listFields }, required: ["publication", "name"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      const p = await findOwnPublication(ctx, args.publication);
      const kind = oneOf(args, "kind", KINDS, "EDITORIAL")!;
      const category = oneOf(args, "category", LIST_CATEGORIES, "FREE_EDITORIAL")!;
      const saved = await saveRegistryList({ id: null, publicationId: p.id, name: str(args, "name", 200) ?? "", kind, category, synonyms: strings(args, "synonyms") ?? [], via: VIA }, ctx.agent.userId);
      if (!saved.ok) throw new ToolError(saved.error);
      await orgAudit(ctx, "ispy.list.created", "ispy_list", saved.id, { via: VIA, agentId: ctx.agent.id, publicationId: p.id, kind, category });
      return { data: { id: saved.id, publication: p.name, message: "List added." }, targetType: "ispy_list", targetId: saved.id };
    },
  },
  {
    name: "update_registry_list",
    title: "Update a registry list",
    description: "Change a list of one of your organization's registry publications: name, kind, type (category) or synonyms. Send only what changes. It stays under its publication.",
    inputSchema: { type: "object", properties: { list_id: { type: "string", description: "From get_registry_publication." }, ...listFields }, required: ["list_id"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: managesPublications,
    run: async (ctx, args) => {
      refuseDestructive(args);
      const id = str(args, "list_id", 40)?.trim().toLowerCase() ?? "";
      if (!UUID.test(id)) throw new ToolError("list_id must be a list id from get_registry_publication.");
      const { list, pub } = await findOwnList(ctx, id);
      const kind = oneOf(args, "kind", KINDS, list.kind === "DEDICATED" ? "DEDICATED" : "EDITORIAL")!;
      const category = oneOf(args, "category", LIST_CATEGORIES) ?? list.category;
      const name = args.name === undefined ? list.name : (str(args, "name", 200) ?? "");
      const saved = await saveRegistryList({ id: list.id, publicationId: pub.id, name, kind, category, synonyms: strings(args, "synonyms") ?? list.synonyms, via: VIA }, ctx.agent.userId);
      if (!saved.ok) throw new ToolError(saved.error);
      await orgAudit(ctx, "ispy.list.updated", "ispy_list", list.id, { via: VIA, agentId: ctx.agent.id, publicationId: pub.id, kind, category });
      return { data: { id: list.id, publication: pub.name, message: "List saved." }, targetType: "ispy_list", targetId: list.id };
    },
  },
];

// ── Pub Size ────────────────────────────────────────────────────────────────

const growthJson = (g: Growth) => (g ? { change: g.change, pct: g.pct } : null);

function sizeJson(row: PubSizeRow, own?: OwnedPublication, brand?: string | null) {
  return {
    pub_code: row.code,
    list_size: row.size,
    publication: own ? own.name : (row.publication?.name ?? (row.sheet.name || null)),
    funnel: own ? own.funnel : (row.publication?.funnel ?? null),
    brand: own ? (brand ?? own.registryBrand?.name ?? null) : (row.publication?.brand ?? null),
    publisher: own ? own.publisher.name : (row.publication?.publisher ?? (row.sheet.publisher || null)),
    in_registry: own ? true : Boolean(row.publication),
    growth: { d1: growthJson(row.growth.d1), d7: growthJson(row.growth.d7), d30: growthJson(row.growth.d30), d365: growthJson(row.growth.d365) },
  };
}

/**
 * Pub Size rows for one organization: only the pub codes of its own registry publications (organizationPublications),
 * each shown with that organization's own record. `allow` narrows by brand (an organization agent's read permission).
 */
/** A pub code that another organization's (or an unlinked) registry publication already uses: refused for agents. */
async function codeUsedElsewhere(organizationId: string, code: string | null | undefined, exceptId: string | null): Promise<string | null> {
  const wanted = normalizePubCode(code ?? "");
  if (!wanted) return null;
  const hit = await ispyDb((tx) =>
    tx.ispyPublication.findFirst({
      where: { deletedAt: null, code: { equals: wanted, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}), publisher: { NOT: { linkedOrganizationId: organizationId } } },
      select: { id: true },
    }),
  );
  return hit ? `The pub code ${wanted} is already used by a publication outside your organization. Ask PubCommand staff if it is yours.` : null;
}

async function orgPublisherIds(organizationId: string): Promise<string[]> {
  return (await ispyDb((tx) => tx.ispyPublisher.findMany({ where: { linkedOrganizationId: organizationId, deletedAt: null }, select: { id: true } }))).map((p) => p.id);
}

export async function organizationPubSizes(organizationId: string, allow: (p: OwnedPublication) => boolean = () => true) {
  const own = (await organizationPublications(organizationId)).filter((p) => p.code && allow(p));
  const byCode = new Map<string, OwnedPublication>();
  for (const p of own) if (!byCode.has(p.code!.toUpperCase())) byCode.set(p.code!.toUpperCase(), p);
  const report = await pubSizeReport();
  // A size belongs to the publication the report matched to its code (the registry's first with that
  // code). Pub codes are unique only per publisher, so a code alone would let an organization read
  // another publisher's size by giving its own publication the same code.
  const ownIds = new Set(own.map((p) => p.id));
  const rows = report.rows.filter((r) => byCode.has(r.code.toUpperCase()) && r.publication !== null && ownIds.has(r.publication.id));
  const seen = new Set(rows.map((r) => r.code.toUpperCase()));
  return { date: report.date, rows: rows.map((r) => ({ row: r, own: byCode.get(r.code.toUpperCase())! })), withoutSize: [...byCode.keys()].filter((c) => !seen.has(c)).sort() };
}

const SIZE_READ = "performance.read";

const PUB_SIZE_TOOLS: Tool[] = [
  {
    name: "pub_sizes",
    title: "Publication list sizes (Pub Size)",
    description:
      "List sizes (active unique customers) of publications by pub code, from Reporting → Pub Size, with growth over 1, 7, 30 and 365 days (change and percent; null until enough days are saved). Organization agents see only their own organization's publications (by the pub codes of its registry publications). Largest first.",
    inputSchema: {
      type: "object",
      properties: {
        pub_code: { type: "string", description: "Only this pub code." },
        organization: { type: "string", description: "Platform agents only: limit to one organization's publications (slug or id)." },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Rows to return (default 50)." },
      },
      additionalProperties: false,
    },
    effect: "read",
    available: (ctx) => ctx.scope === "platform" || ctx.brands.some((b) => agentCan(ctx, SIZE_READ, b.id)),
    run: async (ctx, args) => {
      const code = normalizePubCode(str(args, "pub_code", 40) ?? "");
      const max = limit(args, 50);
      if (ctx.scope === "platform" && !args.organization) {
        const report = await pubSizeReport();
        const rows = report.rows.filter((r) => !code || r.code.toUpperCase() === code);
        return { data: { date: report.date, publications: rows.length, total_size: rows.reduce((n, r) => n + r.size, 0), rows: rows.slice(0, max).map((r) => sizeJson(r)) } };
      }
      let organizationId: string;
      let organizationName: string;
      let allow: (p: OwnedPublication) => boolean = () => true;
      let brandOf: (p: OwnedPublication) => string | null = () => null;
      if (ctx.scope === "platform") {
        const org = await platformOrganization(args);
        organizationId = org.id;
        organizationName = org.name;
      } else {
        if (args.organization) throw new ToolError("organization is only for platform agents. You see your own organization's publications.");
        organizationId = ctx.organization.id;
        organizationName = ctx.organization.name;
        allow = (p) => mayUse(ctx, p.brandId, (brandId) => agentCan(ctx, SIZE_READ, brandId));
        brandOf = (p) => brandName(ctx, p.brandId);
      }
      const { date, rows, withoutSize } = await organizationPubSizes(organizationId, allow);
      const picked = rows.filter((r) => !code || r.row.code.toUpperCase() === code);
      if (code && !picked.length) {
        const known = withoutSize.includes(code);
        throw new ToolError(known ? `${code} has no list size saved yet (it is not in the daily list size sheet).` : `${code} is not a pub code of ${organizationName}'s publications in the Publications registry.`);
      }
      return {
        data: {
          organization: organizationName,
          date,
          publications: picked.length,
          total_size: picked.reduce((n, r) => n + r.row.size, 0),
          rows: picked.slice(0, max).map((r) => sizeJson(r.row, r.own, ctx.scope === "platform" ? null : brandOf(r.own))),
          ...(code ? {} : { codes_without_size: withoutSize }),
        },
      };
    },
  },
];

export const ORG_REGISTRY_TOOLS: Tool[] = [...REGISTRY_TOOLS, ...PUB_SIZE_TOOLS];
