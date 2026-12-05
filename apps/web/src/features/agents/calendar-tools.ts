import { rawPrisma, tenantDb } from "@pubcommand/db";
import { ITEM_TYPES, parseItemType } from "../../../../../modules/editorial/categories";
import { liveRestrictions, resolveRestrictions } from "../../../../../modules/editorial/restrictions";
import { addDays, diffDays, isDay, todayIn } from "../../../../../modules/editorial/dates";
import { FREQUENCIES } from "../../../../../modules/editorial/recurrence";
import { isTrashKind } from "../../../../../modules/editorial/trash";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { listChannels, loadEvent, loadIssue, loadRange } from "../calendar/data";
import { eventDates } from "../calendar/events";
import { loadOptions } from "../calendar/options";
import { brandStages, listProjects, loadProject, projectMembers, projectPicks, projectTitle, type LoadedProject } from "../promo-projects/data";
import { brandGuruOptions, brandPublicationOptions, createProject, moveProjectStage, projectLinkOptions, removeProject, updateProject, type ProjectInput, type ProjectScope } from "../promo-projects/records";
import {
  createEventRecord,
  createIssueRecord,
  deleteEventRecord,
  deleteIssueRecord,
  restoreRecord,
  updateEventRecord,
  updateIssueRecord,
  type CalendarScope,
} from "../calendar/records";
import { listTrash } from "../calendar/trash";
import { loadRestrictions } from "../calendar/restrictions";
import { loadCalendarRegistry, registryPublicationForCode } from "../calendar/registry-links";
import { matchGuru, type CalendarRegistry } from "../calendar/registry-links-core";
import { normalizeName } from "../promo-model/registry-core";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { ToolError, agentAllows, requireEffect, UUID, oneOf, str, strings, type Tool } from "./tool-kit";

/**
 * The editorial calendar (Calendar app: events, issues and promo projects) for AI agents. A "promo" here is a
 * promo project (promo_projects): its promo's title, publication and gurus plus stage, dates and copywriters. Draft
 * copy is never exposed.
 * Organization agents work in their own organization's brands with the permissions a person needs:
 * editorial.read to read, editorial.write to add, change, move, trash and restore. Platform agents
 * name the organization and change things only at a level that allows changes (Platform Editor or Admin). Every save goes
 * through the same save functions as the Calendar's pages (events and issues: features/calendar/records.ts; promo
 * projects: features/promo-projects/records.ts), so checks, the audit log, project history, launch events and Brain
 * notes are the same as for a person.
 */

type Target = { scope: CalendarScope; organizationName: string; brandName: string };

const KINDS = ["event", "issue", "promo"] as const;
type Kind = (typeof KINDS)[number];

const NO_WRITE = "You do not have permission to change the calendar (editorial.write). Ask an admin to change your access in AI Agents MCP.";

async function target(ctx: AgentContext, args: Record<string, unknown>, write: boolean): Promise<Target> {
  if (ctx.scope === "platform") {
    if (write) requireEffect(ctx, "write");
    const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
    if (!wanted) throw new ToolError("organization is required (slug or id).");
    const org = await rawPrisma().organization.findFirst({ where: { deletedAt: null, suspendedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] }, select: { id: true, name: true } });
    if (!org) throw new ToolError(`No organization "${wanted}". Call list_organizations.`);
    const brands = await tenantDb(org.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
    const b = str(args, "brand", 100)?.trim().toLowerCase();
    const brand = b ? brands.find((x) => x.id === b || x.slug === b || x.name.toLowerCase() === b) : brands[0];
    if (!brand) throw new ToolError(b ? `No brand "${b}" in ${org.name}. Brands: ${brands.map((x) => x.name).join(", ")}.` : `${org.name} has no brands.`);
    return { scope: { organizationId: org.id, brandId: brand.id, actorId: ctx.agent.userId }, organizationName: org.name, brandName: brand.name };
  }
  if (args.organization) throw new ToolError("organization is only for platform agents. You work in your own organization.");
  if (!ctx.subject.entitledModuleIds.includes("editorial")) throw new ToolError("The Calendar is not turned on for this organization.");
  const brand = pickBrand(ctx, args.brand);
  if (!brand) throw new ToolError(args.brand ? "No brand by that name you can work in. Call list_brands." : "This organization has no brands yet.");
  if (!agentCan(ctx, "editorial.read", brand.id)) throw new ToolError("You do not have permission to see the calendar (editorial.read). Ask an admin to change your access in AI Agents MCP.");
  if (write && !agentCan(ctx, "editorial.write", brand.id)) throw new ToolError(NO_WRITE);
  return { scope: { organizationId: ctx.organization.id, brandId: brand.id, actorId: ctx.agent.userId }, organizationName: ctx.organization.name, brandName: brand.name };
}

function orgCan(ctx: AgentContext, permission: string) {
  return ctx.subject.entitledModuleIds.includes("editorial") && ctx.brands.some((brand) => agentCan(ctx, permission, brand.id));
}
const canRead = (ctx: AgentContext) => ctx.scope === "platform" || orgCan(ctx, "editorial.read");
/** Changes: platform agents by their level (the gate in tools.ts); organization agents with editorial.write. */
const canWrite = (ctx: AgentContext) => (ctx.scope === "platform" ? true : orgCan(ctx, "editorial.read") && orgCan(ctx, "editorial.write"));

// ── fields: what an agent sends, as the calendar's own form fields ───────────

const EVENT_FIELDS = [
  "name", "eventType", "format", "stage", "marketingStart", "eventDate", "eventEnd", "marketingEnd", "startTime", "endTime", "channels", "hosts", "offer", "promoCode",
  "ctaLink", "registrationLink", "replayLink", "notes", "peakAttendance", "avgAttendance", "registrations", "newSubscribers", "leads", "orders", "revenue", "messages",
  "promo", "repeat", "repeatUntil", "publication", "gurus",
] as const;
const ISSUE_FIELDS = ["title", "publicationCode", "mailDate", "subjectLines", "status", "issueType", "restrictions", "guru", "writer", "list", "body", "notes", "websiteLink", "ctaLink", "offer", "tickers", "promo"] as const;
const PROMO_FIELDS = ["name", "stage", "format", "publication", "gurus", "copywriters", "notes", "targetedDate", "launchDate", "launchEstimated", "hotlistPageUrl", "promoFileUrl"] as const;
const FIELDS: Record<Kind, readonly string[]> = { event: EVENT_FIELDS, issue: ISSUE_FIELDS, promo: PROMO_FIELDS };

const DATE_FIELDS = new Set(["marketingStart", "eventDate", "eventEnd", "marketingEnd", "repeatUntil", "mailDate", "targetedDate", "launchDate"]);
const TIME_FIELDS = new Set(["startTime", "endTime"]);
/** Lists the form takes as one text: subject lines one per line, the rest comma separated. */
const JOINED: Record<string, string> = { subjectLines: "\n", tickers: ", " };

function sentFields(args: Record<string, unknown>, kind: Kind, required: boolean): Record<string, unknown> {
  const fields = args.fields;
  if (fields === undefined && !required) return {};
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new ToolError("fields must be an object of field keys and values (see calendar_options).");
  const allowed = FIELDS[kind];
  const unknown = Object.keys(fields).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new ToolError(`Unknown ${kind} fields: ${unknown.join(", ")}. A ${kind} takes: ${allowed.join(", ")}.`);
  for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
    if (value === null || value === "") continue;
    if (DATE_FIELDS.has(key) && !(typeof value === "string" && isDay(value))) throw new ToolError(`${key} must be a date as YYYY-MM-DD (or "" to clear it).`);
    if (TIME_FIELDS.has(key) && !(typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value))) throw new ToolError(`${key} must be a time as HH:MM, 24-hour (or "" to clear it).`);
    if (key === "repeat" && !(FREQUENCIES as readonly string[]).includes(String(value))) throw new ToolError(`repeat must be one of: ${FREQUENCIES.join(", ")} (or "" for no repeat).`);
    if (key === "issueType" && !parseItemType(value)) throw new ToolError(`issueType must be one of: ${ITEM_TYPES.join(", ")} (an Issue, an Update, a Livestream or a Promo Launch).`);
    if (key === "restrictions" && !(Array.isArray(value) && value.every((v) => typeof v === "string"))) throw new ToolError("restrictions must be an array of content restriction names or ids (calendar_options → choices), or [] for none.");
  }
  return fields as Record<string, unknown>;
}

/** The form a person would post: the stored values, with the sent fields on top. */
function formOf(values: Record<string, unknown>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      const items = value.map((item) => String(item)).filter((item) => item.trim());
      if (JOINED[key]) form.set(key, items.join(JOINED[key]));
      else for (const item of items) form.append(key, item);
    } else if (typeof value === "boolean") {
      if (value) form.set(key, "1");
    } else form.set(key, String(value));
  }
  return form;
}

/** Strict fields only take a listed value (or the record's current one); say so instead of silently keeping the old one. */
async function checkChoice(t: Target, field: "event.stage" | "issue.status", value: unknown, current: string | null) {
  if (value === undefined || value === null || value === "") return;
  const options = await loadOptions(t.scope.organizationId, t.scope.brandId);
  const v = String(value).trim();
  if (!options[field].includes(v) && v !== current) throw new ToolError(`${field.replace(".", " ")} must be one of: ${options[field].join(", ")}.`);
}

/** A promo project of the brand by id or exact promo title; "" clears the link. */
async function promoLink(t: Target, value: unknown): Promise<string> {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) return "";
  const picks = await projectPicks(t.scope.organizationId, { id: t.scope.brandId, name: t.brandName });
  const lower = wanted.toLowerCase();
  const hit = picks.find((p) => p.id === lower) ?? picks.find((p) => p.name.toLowerCase() === lower);
  if (!hit) throw new ToolError(`No promo project "${wanted}" in ${t.brandName}. List them with calendar_list (kinds: ["promo"]).`);
  return hit.id;
}

const projectScope = (t: Target): ProjectScope => ({ ...t.scope, userId: t.scope.actorId });

/** The stage of the brand's list by name or id (Settings → Calendar). Unknown names are refused. */
async function stageFor(t: Target, value: unknown): Promise<string | null> {
  if (value === undefined || value === null || value === "") return null;
  const stages = await brandStages(t.scope.organizationId, t.scope.brandId);
  const w = String(value).trim().toLowerCase();
  const hit = stages.find((s) => s.id === w || s.name.toLowerCase() === w);
  if (!hit) throw new ToolError(`stage must be one of: ${stages.map((s) => s.name).join(", ")}.`);
  return hit.id;
}

/** Publication and gurus from names, codes or ids, as the project form's pickers. Unknown names are refused, never made up. */
async function projectPicksFrom(t: Target, sent: Record<string, unknown>, current: LoadedProject | null): Promise<Pick<ProjectInput, "publicationId" | "guruIds">> {
  let publicationId = current?.promo.publicationRefId ?? null;
  let guruIds = current?.gurus.map((g) => g.id) ?? [];
  // The brand's publications and gurus plus the ones this promo already has, so an update never drops them.
  const options = sent.publication !== undefined || sent.gurus !== undefined ? await projectLinkOptions(t.scope.organizationId, t.scope.brandId, current) : null;
  if (sent.publication !== undefined) {
    const wanted = typeof sent.publication === "string" ? sent.publication.trim().toLowerCase() : "";
    if (!wanted) publicationId = null;
    else {
      const pubs = options!.publications;
      const pub = pubs.find((p) => p.id === wanted || (p.code ?? "").toLowerCase() === wanted || p.name.toLowerCase() === wanted);
      if (!pub) throw new ToolError(`No publication "${String(sent.publication)}" in ${t.brandName}. Publications: ${pubs.map((p) => `${p.code ?? "—"} (${p.name})`).join(", ") || "none yet (add them in Console → Publications)"}.`);
      publicationId = pub.id;
    }
  }
  if (sent.gurus !== undefined) {
    if (!Array.isArray(sent.gurus) || sent.gurus.some((g) => typeof g !== "string")) throw new ToolError("gurus must be a list of guru names or ids.");
    const gurus = options!.gurus;
    guruIds = [];
    for (const raw of sent.gurus as string[]) {
      const w = raw.trim().toLowerCase();
      if (!w) continue;
      const guru = gurus.find((g) => g.id === w || g.name.toLowerCase() === w);
      if (!guru) throw new ToolError(`No guru "${raw}" linked to ${t.brandName}'s publications. Gurus: ${gurus.map((g) => g.name).join(", ") || "none yet"}.`);
      guruIds.push(guru.id);
    }
  }
  return { publicationId, guruIds };
}

/** Copywriters by member name or user id. */
async function copywritersFrom(t: Target, value: unknown): Promise<string[]> {
  if (value === undefined || value === null || value === "") return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new ToolError("copywriters must be a list of member names or user ids.");
  const members = await projectMembers(t.scope.organizationId);
  return (value as string[])
    .filter((v) => v.trim())
    .map((raw) => {
      const w = raw.trim().toLowerCase();
      const m = members.find((x) => x.userId === w || x.name.toLowerCase() === w);
      if (!m) throw new ToolError(`No member "${raw}" in this organization.`);
      return m.userId;
    });
}

const textOr = (sent: Record<string, unknown>, key: string, current: string | null): string | null => (sent[key] === undefined ? current : sent[key] === null || sent[key] === "" ? null : String(sent[key]));

/** The project's details with the sent fields on top. */
async function projectInput(t: Target, sent: Record<string, unknown>, current: LoadedProject | null): Promise<ProjectInput> {
  const p = current?.project;
  return {
    title: textOr(sent, "name", current?.promo.title ?? null) ?? "",
    ...(await projectPicksFrom(t, sent, current)),
    format: textOr(sent, "format", p?.format ?? null),
    targetedDate: textOr(sent, "targetedDate", p?.targetedDate ?? null),
    launchDate: textOr(sent, "launchDate", p?.launchDate ?? null),
    launchEstimated: sent.launchEstimated === undefined ? (p?.launchEstimated ?? false) : sent.launchEstimated === true || sent.launchEstimated === "true" || sent.launchEstimated === "1",
    notes: textOr(sent, "notes", p?.notes ?? null),
    hotlistPageUrl: textOr(sent, "hotlistPageUrl", p?.hotlistPageUrl ?? null),
    promoFileUrl: textOr(sent, "promoFileUrl", p?.promoFileUrl ?? null),
  };
}

// ── registry links (events and issues): ids or names of the organization's own records ──

const registryHelp = "calendar_options lists your organization's publications, gurus and lists (registry).";

/** A registry publication of the brand by id, pub code, name or alias. Unknown names are refused, never made up. */
function registryPublication(t: Target, registry: CalendarRegistry, value: unknown): string {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) return "";
  const key = normalizeName(wanted);
  const hits = registry.publications.filter((p) => p.id === wanted.toLowerCase() || (p.code && p.code.toUpperCase() === wanted.toUpperCase()) || normalizeName(p.name) === key);
  if (hits.length !== 1) throw new ToolError(`${hits.length ? "More than one" : "No"} publication "${wanted}" in ${t.brandName}. Send its id. ${registryHelp}`);
  return hits[0]!.id;
}

/**
 * A registry guru of the organization by id, name or alias. Unknown names are refused. A name that matches several
 * gurus is never guessed: it returns null, the caller keeps it as typed text (a guest host or the writer), which puts
 * it on Settings → Calendar → Needs linking, and a note tells the agent so.
 */
function registryGuru(t: Target, registry: CalendarRegistry, value: unknown, notes: string[]): string | null {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) return "";
  const byId = registry.gurus.find((g) => g.id === wanted.toLowerCase());
  if (byId) return byId.id;
  const m = matchGuru(registry.gurus, wanted);
  if (m.kind === "linked") return m.guru.id;
  if (m.kind === "ambiguous") {
    notes.push(`"${wanted}" matches more than one guru (${m.gurus.map((g) => `${g.name} ${g.id}`).join(", ")}), so it was not guessed: it was kept as typed and is on Settings → Calendar → Needs linking. Send the guru's id to link it.`);
    return null;
  }
  throw new ToolError(`No guru "${wanted}" in ${t.organizationName}. Gurus are never made up here: use a guest host (hosts) or writer for someone who is not one. ${registryHelp}`);
}

/**
 * A registry list of the issue's publication, by id or name. publication: the issue's registry publication (null when
 * its Publication Setup record has none). A list of another publication, or any list when there is none, is refused.
 */
function registryList(t: Target, registry: CalendarRegistry, value: unknown, publication: { id: string; name: string } | null): string {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) return "";
  if (!publication) throw new ToolError(`The issue's publication has no lists in the Publications registry, so it cannot have a list. Send list "" for none. ${registryHelp}`);
  const key = normalizeName(wanted);
  const own = registry.lists.filter((l) => l.publicationId === publication.id);
  const fits = (l: { id: string; name: string }) => l.id === wanted.toLowerCase() || normalizeName(l.name) === key;
  const hits = own.filter(fits);
  if (hits.length === 1) return hits[0]!.id;
  const names = own.map((l) => l.name).join(", ") || "none";
  if (hits.length > 1) throw new ToolError(`More than one list "${wanted}" under ${publication.name}. Send its id. Its lists: ${names}.`);
  const elsewhere = registry.lists.find(fits);
  const otherPub = elsewhere ? registry.publications.find((p) => p.id === elsewhere.publicationId)?.name : null;
  if (elsewhere) throw new ToolError(`"${elsewhere.name}" is a list of ${otherPub ?? "another publication"}, not of the issue's publication ${publication.name}. Its lists: ${names}.`);
  throw new ToolError(`No list "${wanted}" under ${publication.name}. Its lists: ${names}. ${registryHelp}`);
}

type RegistryContext = { publication: { id: string; name: string } | null; currentHosts: readonly string[]; notes: string[] };

/** Sent registry fields → the form's picker fields (publicationId, guruIds / guruId, listId; ambiguous names → hosts / writer). */
async function registryFields(t: Target, kind: Kind, sent: Record<string, unknown>, rc: RegistryContext): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const wantsRegistry = sent.publication !== undefined || sent.gurus !== undefined || sent.guru !== undefined || sent.list !== undefined;
  if (!wantsRegistry) return out;
  const registry = await loadCalendarRegistry(t.scope.organizationId, t.scope.brandId);
  if (kind === "event") {
    if (sent.publication !== undefined) out.publicationId = registryPublication(t, registry, sent.publication);
    if (sent.gurus !== undefined) {
      if (!Array.isArray(sent.gurus) || sent.gurus.some((g) => typeof g !== "string")) throw new ToolError("gurus must be a list of guru names or ids.");
      const named = (sent.gurus as string[]).filter((g) => g.trim());
      const picked = named.map((g) => registryGuru(t, registry, g, rc.notes));
      out.guruIds = picked.filter((id): id is string => Boolean(id));
      const pending = named.filter((_, n) => picked[n] === null);
      if (pending.length) out.hosts = [...(Array.isArray(sent.hosts) ? (sent.hosts as string[]) : rc.currentHosts), ...pending];
    }
  }
  if (kind === "issue") {
    if (sent.guru !== undefined) {
      const picked = registryGuru(t, registry, sent.guru, rc.notes);
      out.guruId = picked ?? "";
      if (picked === null && sent.writer === undefined) out.writer = String(sent.guru).trim();
    }
    if (sent.list !== undefined) out.listId = registryList(t, registry, sent.list, rc.publication);
  }
  return out;
}

const withNotes = (message: string, notes: string[]): string => (notes.length ? `${message} ${notes.join(" ")}` : message);

// ── records → JSON ──────────────────────────────────────────────────────────

type EventLoaded = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;
type IssueLoaded = NonNullable<Awaited<ReturnType<typeof loadIssue>>>;

async function promoName(t: Target, id: string | null): Promise<{ id: string; name: string } | null> {
  return projectTitle(t.scope.organizationId, t.scope.brandId, id);
}

async function eventJson(t: Target, loaded: EventLoaded) {
  const e = loaded.event;
  return {
    kind: "event",
    id: e.id,
    page: `/editorial/events/${e.id}`,
    name: e.name,
    stage: e.stage,
    eventType: e.eventType,
    format: e.format,
    ...loaded.dates,
    startTime: e.startTime,
    endTime: e.endTime,
    channels: e.channels,
    publication: loaded.publication,
    gurus: loaded.gurus,
    hosts: e.hosts,
    offer: e.offer,
    promoCode: e.promoCode,
    ctaLink: e.ctaLink,
    registrationLink: e.registrationLink,
    replayLink: e.replayLink,
    notes: e.notes,
    results: { peakAttendance: e.peakAttendance, avgAttendance: e.avgAttendance, registrations: e.registrations, newSubscribers: e.newSubscribers, leads: e.leads, orders: e.orders, revenue: e.revenue, messages: e.messages },
    promo: await promoName(t, e.promoProjectId),
    series: loaded.series ? { ...loaded.series, laterOccurrences: loaded.followingCount } : null,
  };
}

async function issueJson(t: Target, loaded: IssueLoaded) {
  const i = loaded.issue;
  const list = await loadRestrictions(t.scope.organizationId, t.scope.brandId);
  return {
    kind: "issue",
    id: i.id,
    page: `/editorial/issues/${i.id}`,
    title: i.title,
    publicationCode: i.publicationCode,
    mailDate: loaded.mailDate,
    status: i.status,
    issueType: i.issueType,
    restrictions: list.filter((r) => loaded.restrictionIds.includes(r.id)).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => ({ id: r.id, name: r.name, ...(r.deletedAt ? { removed: true } : {}) })),
    // Put on the Calendar by a publishing schedule (the schedule feed): its slot, and whether a person has changed it
    // (then the schedule never moves or removes it). offSchedule: changed by a person, no longer on its schedule.
    schedule: i.schedulePublicationId
      ? { publicationId: i.schedulePublicationId, category: i.scheduleCategory, date: i.scheduleDate?.toISOString().slice(0, 10) ?? null, editedByPerson: Boolean(i.scheduleTouchedAt) }
      : null,
    offSchedule: Boolean(i.offScheduleAt),
    registryPublication: loaded.registryPublication,
    guru: loaded.guru,
    writer: i.writer,
    list: loaded.list,
    subjectLines: i.subjectLines,
    body: i.body,
    notes: i.notes,
    websiteLink: i.websiteLink,
    ctaLink: i.ctaLink,
    offer: i.offer,
    tickers: i.tickers,
    promo: await promoName(t, i.promoProjectId),
  };
}

function promoJson(loaded: LoadedProject) {
  const p = loaded.project;
  return {
    kind: "promo",
    id: p.id,
    page: `/editorial/promos/${p.id}`,
    name: loaded.promo.title,
    stage: loaded.stage.name,
    format: p.format,
    publication: loaded.publication ? { id: loaded.publication.id, code: loaded.publication.code, name: loaded.publication.name } : null,
    gurus: loaded.gurus.map((g) => g.name),
    copywriters: p.people.filter((x) => x.role === "copywriter").map((x) => loaded.names.get(x.userId) ?? "Someone"),
    notes: p.notes,
    targetedDate: p.targetedDate,
    launchDate: p.launchDate,
    launchEstimated: p.launchEstimated,
    hotlistPageUrl: p.hotlistPageUrl,
    promoFileUrl: p.promoFileUrl,
    copyPlatformVersions: loaded.platforms.map((x) => ({ id: x.id, version: x.versionNo })),
    launchEventId: p.launchEventId,
  };
}

// ── loading one record (live, of the brand) ─────────────────────────────────

function id(args: Record<string, unknown>): string {
  const value = (str(args, "id", 40) ?? "").trim().toLowerCase();
  if (!UUID.test(value)) throw new ToolError("id must be an id from calendar_list or calendar_get.");
  return value;
}

async function mustEvent(t: Target, eventId: string) {
  const loaded = await loadEvent(t.scope.organizationId, t.scope.brandId, eventId);
  if (!loaded) throw new ToolError(`No event ${eventId} in ${t.brandName} (deleted events are in calendar_trash).`);
  return loaded;
}
async function mustIssue(t: Target, issueId: string) {
  const loaded = await loadIssue(t.scope.organizationId, t.scope.brandId, issueId);
  if (!loaded) throw new ToolError(`No issue ${issueId} in ${t.brandName} (deleted issues are in calendar_trash).`);
  return loaded;
}
async function mustPromo(t: Target, projectId: string) {
  const loaded = await loadProject(t.scope.organizationId, projectId);
  if (!loaded || loaded.project.brandId !== t.scope.brandId) throw new ToolError(`No promo project ${projectId} in ${t.brandName}.`);
  return loaded;
}

async function getJson(t: Target, kind: Kind, recordId: string) {
  if (kind === "event") return eventJson(t, await mustEvent(t, recordId));
  if (kind === "issue") return issueJson(t, await mustIssue(t, recordId));
  return promoJson(await mustPromo(t, recordId));
}

/** An event's stored values as its edit form shows them (the repeat controls as the series is now). */
function eventForm(loaded: EventLoaded): Record<string, unknown> {
  const e = loaded.event;
  return {
    name: e.name, eventType: e.eventType, format: e.format, stage: e.stage, ...eventDates(e), startTime: e.startTime, endTime: e.endTime, channels: e.channels, hosts: e.hosts,
    offer: e.offer, promoCode: e.promoCode, ctaLink: e.ctaLink, registrationLink: e.registrationLink, replayLink: e.replayLink, notes: e.notes, peakAttendance: e.peakAttendance,
    avgAttendance: e.avgAttendance, registrations: e.registrations, newSubscribers: e.newSubscribers, leads: e.leads, orders: e.orders, revenue: e.revenue, messages: e.messages,
    promoProjectId: e.promoProjectId, repeat: loaded.series?.active ? loaded.series.frequency : "", repeatUntil: loaded.series?.until ?? "",
    publicationId: e.publicationId ?? "", guruIds: loaded.gurus.map((g) => g.id),
  };
}

function issueForm(loaded: IssueLoaded): Record<string, unknown> {
  const i = loaded.issue;
  return {
    title: i.title, publicationCode: i.publicationCode, mailDate: loaded.mailDate, subjectLines: i.subjectLines, status: i.status, issueType: i.issueType, writer: i.writer,
    body: i.body, notes: i.notes, websiteLink: i.websiteLink, ctaLink: i.ctaLink, offer: i.offer, tickers: i.tickers, promoProjectId: i.promoProjectId,
    guruId: i.guruId ?? "", listId: i.listId ?? "",
  };
}

/**
 * Sent content restrictions (names or ids) → the form's tick boxes, against the brand's list. Unknown names are an
 * error (never added to the list); a removed entry is accepted only when the item already has it.
 */
async function restrictionFields(t: Target, sent: unknown, current: string[]): Promise<Record<string, unknown>> {
  if (sent === undefined) return {};
  const values = Array.isArray(sent) ? sent : sent === null || sent === "" ? [] : [sent];
  const list = await loadRestrictions(t.scope.organizationId, t.scope.brandId);
  const { ids, unknown } = resolveRestrictions(values, list, current);
  if (unknown.length) throw new ToolError(`Unknown content restriction: ${unknown.join(", ")}. ${t.brandName} has: ${liveRestrictions(list).map((r) => r.name).join(", ") || "none"} (Settings → Calendar → Content restrictions). New ones are added there, not here.`);
  return { restrictionsField: "1", restrictionIds: ids };
}

/** Sent fields (events and issues) → form fields: the promo project link and the registry links resolved to ids. */
async function formFields(t: Target, kind: Kind, sent: Record<string, unknown>, rc: RegistryContext = { publication: null, currentHosts: [], notes: [] }, currentRestrictions: string[] = []): Promise<Record<string, unknown>> {
  const { promo, publication: _p, gurus: _g, guru: _guru, list: _list, restrictions, ...rest } = sent;
  const out: Record<string, unknown> = { ...rest };
  if (kind === "issue") Object.assign(out, await restrictionFields(t, restrictions, currentRestrictions));
  if (promo !== undefined) out.promoProjectId = await promoLink(t, promo);
  Object.assign(out, await registryFields(t, kind, sent, rc));
  return out;
}

/** Save an update of one record from the stored values plus the changed fields. */
async function saveUpdate(t: Target, kind: Kind, recordId: string, sent: Record<string, unknown>, seriesScope: string | undefined) {
  if (kind === "event") {
    const loaded = await mustEvent(t, recordId);
    await checkChoice(t, "event.stage", sent.stage, loaded.event.stage);
    const notes: string[] = [];
    const form = formOf({ ...eventForm(loaded), ...(await formFields(t, kind, sent, { publication: null, currentHosts: loaded.event.hosts, notes })), scope: seriesScope ?? "single" });
    const result = await updateEventRecord(t.scope, loaded.event, form);
    if (!result.ok) throw new ToolError(result.error);
    const message = result.touched > 1 ? `Saved this and ${result.touched - 1} later occurrences.` : "Saved.";
    return { message: withNotes(message, notes), record: await eventJson(t, await mustEvent(t, recordId)) };
  }
  if (kind === "issue") {
    const loaded = await mustIssue(t, recordId);
    await checkChoice(t, "issue.status", sent.status, loaded.issue.status);
    // A list is looked up under the issue's publication: the sent one when it changes.
    const notes: string[] = [];
    const code = typeof sent.publicationCode === "string" && sent.publicationCode.trim() ? sent.publicationCode.trim() : loaded.issue.publicationCode;
    const publication = await registryPublicationForCode(t.scope.organizationId, t.scope.brandId, code);
    const result = await updateIssueRecord(t.scope, loaded.issue, formOf({ ...issueForm(loaded), ...(await formFields(t, kind, sent, { publication, currentHosts: [], notes }, loaded.restrictionIds)) }));
    if (!result.ok) throw new ToolError(result.error);
    return { message: withNotes("Saved.", notes), record: await issueJson(t, await mustIssue(t, recordId)) };
  }
  const before = await mustPromo(t, recordId);
  const stageId = await stageFor(t, sent.stage);
  if (sent.copywriters !== undefined) throw new ToolError("Change copywriters on the promo project's page (People).");
  const { stage: _stage, ...details } = sent;
  const changed: string[] = [];
  let launchEvent = false;
  if (Object.keys(details).length) {
    const result = await updateProject(projectScope(t), before, await projectInput(t, details, before));
    if (!result.ok) throw new ToolError(result.error);
    changed.push(...result.changed);
    launchEvent = result.launchEvent;
  }
  if (stageId && stageId !== before.stage.id) {
    // Reaching the launch stage with a draft promo is Go Live: agents use promo_go_live (it checks the drafts rule).
    const current = await mustPromo(t, recordId);
    const launching = current.stages.find((s) => s.id === stageId)?.isLaunch && current.promo.lifecycle === "draft";
    if (launching) throw new ToolError("Moving this project to its launch stage makes the promo live with a draft. Use promo_go_live (it picks the draft).");
    const moved = await moveProjectStage(projectScope(t), current, stageId);
    if (!moved.ok) throw new ToolError(moved.error);
    changed.push("Stage");
    if (moved.stillLive) changed.push("The promo stays live");
  }
  return { message: launchEvent ? "Saved. Its launch event is on the calendar." : "Saved.", changed, record: promoJson(await mustPromo(t, recordId)) };
}

// ── shared argument shapes ──────────────────────────────────────────────────

const where = {
  organization: { type: "string", description: "Platform agents only: the organization (slug or id)." },
  brand: { type: "string", description: "Brand id, slug or name (default: the first brand)." },
};
const kindArg = { kind: { type: "string", enum: [...KINDS], description: "event (live events, webinars, launches), issue (an editorial issue of a publication) or promo (a promo project in the promo pipeline)." } };
const fieldsArg = {
  fields: {
    type: "object",
    description:
      "The record's fields by key (calendar_options lists them per kind, with the allowed stages and statuses). Dates are YYYY-MM-DD, times HH:MM; lists (channels, hosts, subjectLines, tickers, gurus, copywriters) are arrays of strings; \"\" clears a field. promo (events and issues) links a promo project by id or title. Events: publication (a registry publication: id, pub code or name), gurus (host gurus: registry ids or names; the whole list), hosts (guest hosts who are not gurus). Issues: restrictions (content restrictions by name or id from calendar_options; the whole list, [] clears; unknown names are refused), guru (a registry guru id or name), writer (only for a writer who is not a guru), list (a registry list of the issue's publication: id or name; a list of another publication is refused, and changing the publication clears the old list). Registry names must be your organization's own records (calendar_options → registry); unknown names are refused, and a name that matches several gurus is kept as typed (on Settings → Calendar → Needs linking) rather than guessed. Promos: publication is a pub code, name or id of the brand's publications; gurus are names or ids linked to those publications; copywriters (new promos only) are member names.",
  },
};
const seriesScopeArg = {
  series_scope: { type: "string", enum: ["single", "following"], description: "Events in a repeating series: change only this occurrence (single, the default) or it and every later one (following; this is also where repeat and repeatUntil apply)." },
};

function requireKind(args: Record<string, unknown>): Kind {
  const kind = oneOf(args, "kind", KINDS);
  if (!kind) throw new ToolError(`kind is required: ${KINDS.join(", ")}.`);
  return kind;
}

export const CALENDAR_TOOLS: Tool[] = [
  {
    name: "calendar_options",
    title: "Calendar options and fields",
    description:
      "What the editorial calendar accepts in a brand: the field keys of an event, an issue and a promo; the brand's event stages, types and formats, issue statuses and types, promo stages; its publications (pub codes), channels and gurus; and the repeat choices. Call this before calendar_create / calendar_update.",
    inputSchema: { type: "object", properties: { ...where }, additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const [options, channels, publications, gurus, stages, registry, restrictions] = await Promise.all([
        loadOptions(t.scope.organizationId, t.scope.brandId),
        listChannels(t.scope.organizationId, t.scope.brandId),
        brandPublicationOptions(t.scope.organizationId, t.scope.brandId),
        brandGuruOptions(t.scope.organizationId, t.scope.brandId),
        brandStages(t.scope.organizationId, t.scope.brandId),
        loadCalendarRegistry(t.scope.organizationId, t.scope.brandId),
        loadRestrictions(t.scope.organizationId, t.scope.brandId),
      ]);
      const pubName = new Map(registry.publications.map((p) => [p.id, p.name]));
      return {
        data: {
          brand: `${t.organizationName} · ${t.brandName}`,
          can_change: agentAllows(ctx, "write") && (ctx.scope === "platform" || agentCan(ctx, "editorial.write", t.scope.brandId)),
          fields: { event: EVENT_FIELDS, issue: ISSUE_FIELDS, promo: PROMO_FIELDS },
          required: { event: ["name"], issue: ["title", "publicationCode"], promo: ["name"] },
          choices: {
            "event.stage (only these)": options["event.stage"],
            "event.eventType (suggested)": options["event.type"],
            "event.format (suggested)": options["event.format"],
            "issue.status (only these)": options["issue.status"],
            "issue.issueType (only these; default issue, or promo_launch for a new issue linked to a promo)": ITEM_TYPES,
            "issue.restrictions (content restrictions: only these, by name or id; several allowed)": liveRestrictions(restrictions).map((r) => ({ id: r.id, name: r.name })),
            "promo.stage (only these, in order)": stages.map((s) => s.name),
            "event.repeat": FREQUENCIES,
          },
          publications: publications.map((p) => ({ code: p.code, name: p.name, id: p.id })),
          channels: channels.map((c) => c.name),
          gurus: gurus.map((g) => ({ name: g.name, id: g.id })),
          registry: {
            about: "Your organization's own Publications registry records. Events link publication and gurus (hosts), issues link guru and list, by these ids or names.",
            publications: registry.publications.map((p) => ({ id: p.id, name: p.name, code: p.code })),
            gurus: registry.gurus.map((g) => ({ id: g.id, name: g.name, ...(g.aliases.length ? { aliases: g.aliases } : {}) })),
            lists: registry.lists.map((l) => ({ id: l.id, name: l.name, publication: pubName.get(l.publicationId) ?? null, publicationId: l.publicationId })),
          },
          rules: [
            "An event's dates must be in order: marketingStart ≤ eventDate ≤ eventEnd ≤ marketingEnd. A repeating event (repeat) needs an eventDate.",
            "An issue's publicationCode must be one of the brand's publications. Its list must be a list of that publication (registry.lists[].publicationId); changing the publication clears the old list.",
            "gurus (promos) are gurus linked to the promo's publication; gurus and guru on events and issues are registry gurus (registry.gurus).",
            "A typed guest host or writer that names one of your gurus is linked to that guru. Other typed names stay as text and show on Settings → Calendar → Needs linking. A guru name that matches several gurus is never guessed: it stays as text there too (send the id to link it).",
            "A promo is a promo project. A new one starts as a draft promo in the first stage (Idea) unless stage says otherwise. Stages are set in Settings → Calendar.",
            "A promo project past the Idea stage with a launch or targeted date gets one launch event on the calendar automatically.",
            "Deleted events and issues go to the trash (calendar_trash, calendar_restore). A deleted promo project cannot be restored here.",
          ],
        },
      };
    },
  },
  {
    name: "calendar_list",
    title: "List the calendar",
    description:
      "What is on a brand's editorial calendar between two dates: events whose marketing window or event days overlap it, issues mailed in it, and promos launching or targeted in it. Defaults: today to 30 days on (New York time), every kind.",
    inputSchema: {
      type: "object",
      properties: {
        ...where,
        from: { type: "string", description: "YYYY-MM-DD (default today)." },
        to: { type: "string", description: "YYYY-MM-DD (default from + 30 days). At most 366 days after from." },
        kinds: { type: "array", items: { type: "string", enum: [...KINDS] }, description: "Only these kinds (default all)." },
        publication: { type: "string", description: "Issues of this pub code only." },
        issueType: { type: "string", enum: [...ITEM_TYPES], description: "Issues of this type only: issue, update, livestream or promo_launch." },
        restriction: { type: "string", description: "Issues with this content restriction only (name or id, calendar_options)." },
      },
      additionalProperties: false,
    },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const from = str(args, "from", 10) || todayIn();
      if (!isDay(from)) throw new ToolError("from must be YYYY-MM-DD.");
      const to = str(args, "to", 10) || addDays(from, 30);
      if (!isDay(to)) throw new ToolError("to must be YYYY-MM-DD.");
      if (to < from) throw new ToolError("to is before from.");
      if (diffDays(from, to) > 366) throw new ToolError("Ask for at most a year at a time.");
      const kinds = (strings(args, "kinds") ?? [...KINDS]).filter((k): k is Kind => (KINDS as readonly string[]).includes(k));
      const pub = str(args, "publication", 40)?.trim().toUpperCase();
      const range = kinds.includes("event") || kinds.includes("issue") ? await loadRange(t.scope.organizationId, t.scope.brandId, from, to) : { events: [], issues: [] };
      const promos = kinds.includes("promo") ? await listProjects(t.scope.organizationId, [{ id: t.scope.brandId, name: t.brandName }]) : [];
      const inRange = (d: string | null) => Boolean(d && d >= from && d <= to);
      const events = kinds.includes("event") ? range.events : [];
      const issueType = parseItemType(str(args, "issueType", 20) ?? "");
      const wantedRestriction = str(args, "restriction", 100)?.trim();
      let restrictionName: string | null = null;
      if (wantedRestriction) {
        const list = await loadRestrictions(t.scope.organizationId, t.scope.brandId);
        const { ids, unknown } = resolveRestrictions([wantedRestriction], list, list.map((r) => r.id));
        if (unknown.length) throw new ToolError(`Unknown content restriction "${wantedRestriction}". ${t.brandName} has: ${liveRestrictions(list).map((r) => r.name).join(", ") || "none"}.`);
        restrictionName = list.find((r) => r.id === ids[0])?.name ?? null;
      }
      const issues = kinds.includes("issue")
        ? range.issues.filter((i) => (!pub || i.publicationCode.toUpperCase() === pub) && (!issueType || i.issueType === issueType) && (!restrictionName || i.restrictions.includes(restrictionName)))
        : [];
      const promoRows = promos.filter((p) => inRange(p.launchDate) || inRange(p.targetedDate));
      const MAX = 300;
      return {
        data: {
          brand: `${t.organizationName} · ${t.brandName}`,
          from,
          to,
          events: events.slice(0, MAX).map((e) => ({ id: e.id, name: e.name, stage: e.stage, eventType: e.eventType, format: e.format, marketingStart: e.marketingStart, eventDate: e.eventDate, eventEnd: e.eventEnd, marketingEnd: e.marketingEnd, startTime: e.startTime, channels: e.channels, hosts: e.hosts, repeating: Boolean(e.seriesId) })),
          issues: issues.slice(0, MAX).map((i) => ({ id: i.id, title: i.title, publicationCode: i.publicationCode, mailDate: i.mailDate, status: i.status, issueType: i.issueType, restrictions: i.restrictions, writer: i.writer, subjectLines: i.subjectLines, fromSchedule: i.fromSchedule, offSchedule: i.offSchedule })),
          promos: promoRows.slice(0, MAX).map((p) => ({ id: p.id, name: p.title, stage: p.stage.name, publicationCode: p.pubCode, format: p.format, launchDate: p.launchDate, launchEstimated: p.launchEstimated, targetedDate: p.targetedDate, copywriters: p.copywriters, gurus: p.gurus })),
          ...(events.length > MAX || issues.length > MAX || promoRows.length > MAX ? { truncated: `Only the first ${MAX} of each kind; ask for a shorter range.` } : {}),
        },
      };
    },
  },
  {
    name: "calendar_get",
    title: "Get a calendar item",
    description: "One event (with its series), issue (with its body) or promo of the brand, with every field.",
    inputSchema: { type: "object", properties: { ...where, ...kindArg, id: { type: "string" } }, required: ["kind", "id"], additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const kind = requireKind(args);
      const recordId = id(args);
      return { data: await getJson(t, kind, recordId), targetType: kind === "promo" ? "promo_project" : `calendar_${kind}`, targetId: recordId };
    },
  },
  {
    name: "calendar_create",
    title: "Add to the calendar",
    description:
      "Add an event, an issue or a promo to a brand's calendar, as the calendar's own New forms do. Required: an event's name; an issue's title and publicationCode; a promo's name. An issue's issueType is its type: issue (default), update, livestream (each fills the matching Planner slot) or promo_launch (the send that launches a promo; the default when promo is set and issueType is not). An issue's restrictions are its content restrictions (names or ids from calendar_options; several allowed; unknown names are refused). An event with repeat (weekly, biweekly, monthly, quarterly) and an eventDate becomes a repeating series.",
    inputSchema: { type: "object", properties: { ...where, ...kindArg, ...fieldsArg }, required: ["kind", "fields"], additionalProperties: false },
    effect: "write",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const kind = requireKind(args);
      const sent = sentFields(args, kind, true);
      const notes: string[] = [];
      const code = kind === "issue" && typeof sent.publicationCode === "string" ? sent.publicationCode.trim() : "";
      const publication = code ? await registryPublicationForCode(t.scope.organizationId, t.scope.brandId, code) : null;
      if (kind === "event") {
        const fields = await formFields(t, kind, sent, { publication, currentHosts: [], notes });
        await checkChoice(t, "event.stage", sent.stage, null);
        const result = await createEventRecord(t.scope, formOf(fields));
        if (!result.ok) throw new ToolError(result.error);
        return { data: { message: withNotes(result.generated ? `Event saved with ${result.generated} more occurrences.` : "Event saved.", notes), record: await getJson(t, kind, result.id) }, targetType: "calendar_event", targetId: result.id };
      }
      if (kind === "issue") {
        const fields = await formFields(t, kind, sent, { publication, currentHosts: [], notes });
        await checkChoice(t, "issue.status", sent.status, null);
        const result = await createIssueRecord(t.scope, formOf(fields));
        if (!result.ok) throw new ToolError(result.error);
        return { data: { message: withNotes("Issue saved.", notes), record: await getJson(t, kind, result.id) }, targetType: "calendar_issue", targetId: result.id };
      }
      const stages = await brandStages(t.scope.organizationId, t.scope.brandId);
      const stageId = (await stageFor(t, sent.stage)) ?? stages[0]?.id;
      if (!stageId) throw new ToolError(`${t.brandName} has no promo project stages. Set them in Settings → Calendar.`);
      const result = await createProject(projectScope(t), { ...(await projectInput(t, sent, null)), stageId, copywriterIds: await copywritersFrom(t, sent.copywriters) });
      if (!result.ok) throw new ToolError(result.error);
      return {
        data: { message: result.launchEvent ? "Promo project saved. Its launch event is on the calendar." : "Promo project saved (its promo stays a draft until it launches).", record: await getJson(t, kind, result.id) },
        targetType: "promo_project",
        targetId: result.id,
      };
    },
  },
  {
    name: "calendar_update",
    title: "Change a calendar item",
    description:
      "Change an event, issue or promo: send only the fields to change; the rest keep their values. For an event in a repeating series, series_scope decides whether later occurrences change too.",
    inputSchema: { type: "object", properties: { ...where, ...kindArg, id: { type: "string" }, ...fieldsArg, ...seriesScopeArg }, required: ["kind", "id", "fields"], additionalProperties: false },
    effect: "write",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const kind = requireKind(args);
      const recordId = id(args);
      const sent = sentFields(args, kind, true);
      const seriesScope = oneOf(args, "series_scope", ["single", "following"] as const);
      return { data: await saveUpdate(t, kind, recordId, sent, seriesScope), targetType: kind === "promo" ? "promo_project" : `calendar_${kind}`, targetId: recordId };
    },
  },
  {
    name: "calendar_move",
    title: "Reschedule a calendar item",
    description:
      "Move an item to another day. An event moves its whole window (marketing start and end, event end) by the same number of days as its event date; an issue changes its mail date; a promo its launch date (or targeted date with date_field). For a repeating event, series_scope following moves it and every later occurrence.",
    inputSchema: {
      type: "object",
      properties: {
        ...where,
        ...kindArg,
        id: { type: "string" },
        date: { type: "string", description: "The new day, YYYY-MM-DD." },
        date_field: { type: "string", enum: ["launchDate", "targetedDate"], description: "Promos only: which date to move (default launchDate)." },
        ...seriesScopeArg,
      },
      required: ["kind", "id", "date"],
      additionalProperties: false,
    },
    effect: "write",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const kind = requireKind(args);
      const recordId = id(args);
      const day = str(args, "date", 10) ?? "";
      if (!isDay(day)) throw new ToolError("date must be YYYY-MM-DD.");
      const seriesScope = oneOf(args, "series_scope", ["single", "following"] as const);
      let sent: Record<string, unknown>;
      if (kind === "event") {
        const dates = (await mustEvent(t, recordId)).dates;
        const anchor = dates.eventDate ?? dates.marketingStart;
        if (!anchor) sent = { eventDate: day };
        else {
          const shift = diffDays(anchor, day);
          const moved = (d: string | null) => (d ? addDays(d, shift) : null);
          sent = { marketingStart: moved(dates.marketingStart), eventDate: dates.eventDate ? day : null, eventEnd: moved(dates.eventEnd), marketingEnd: moved(dates.marketingEnd) };
          if (!dates.eventDate) sent.marketingStart = day;
        }
      } else if (kind === "issue") sent = { mailDate: day };
      else sent = { [oneOf(args, "date_field", ["launchDate", "targetedDate"] as const, "launchDate")!]: day };
      return { data: await saveUpdate(t, kind, recordId, sent, seriesScope), targetType: kind === "promo" ? "promo_project" : `calendar_${kind}`, targetId: recordId };
    },
  },
  {
    name: "calendar_delete",
    title: "Delete a calendar item",
    description:
      "Delete an event or issue: it goes to the brand's trash (calendar_trash) and can be restored with calendar_restore. For a repeating event, series_scope following also trashes every later occurrence and ends the series there. A deleted promo project leaves the pipeline (events and issues keep their dates; its promo stays) and cannot be restored here.",
    inputSchema: { type: "object", properties: { ...where, ...kindArg, id: { type: "string" }, ...seriesScopeArg }, required: ["kind", "id"], additionalProperties: false },
    effect: "delete",
    permission: "editorial.write",
    undo: "events and issues: calendar_restore (Calendar Trash); a promo project cannot be restored",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const kind = requireKind(args);
      const recordId = id(args);
      if (kind === "event") {
        const loaded = await mustEvent(t, recordId);
        const count = await deleteEventRecord(t.scope, loaded.event, oneOf(args, "series_scope", ["single", "following"] as const, "single")!);
        return { data: { message: `${count > 1 ? `${count} occurrences` : "Event"} moved to the trash.`, trashed: count }, targetType: "calendar_event", targetId: recordId };
      }
      if (kind === "issue") {
        await deleteIssueRecord(t.scope, (await mustIssue(t, recordId)).issue);
        return { data: { message: "Issue moved to the trash.", trashed: 1 }, targetType: "calendar_issue", targetId: recordId };
      }
      const loaded = await mustPromo(t, recordId);
      await removeProject(projectScope(t), loaded);
      return { data: { message: `${loaded.promo.title} taken off the Calendar. Events and issues keep their dates; their promo link is hidden.` }, targetType: "promo_project", targetId: recordId };
    },
  },
  {
    name: "calendar_trash",
    title: "The calendar's trash",
    description: "The brand's deleted events, issues and repeating series, newest first, with why one cannot be restored on its own.",
    inputSchema: { type: "object", properties: { ...where }, additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const rows = await listTrash(t.scope.organizationId, t.scope.brandId);
      return { data: { brand: `${t.organizationName} · ${t.brandName}`, trash: rows.slice(0, 200).map((r) => ({ kind: r.kind, id: r.id, title: r.title, detail: r.detail, deletedAt: r.deletedAt.toISOString(), cannotRestore: r.blocker })) } };
    },
  },
  {
    name: "calendar_restore",
    title: "Restore from the calendar's trash",
    description: "Bring back a deleted event, issue or repeating series (with the occurrences trashed with it), as Settings → Calendar → Trash → Restore does.",
    inputSchema: { type: "object", properties: { ...where, kind: { type: "string", enum: ["event", "issue", "series"] }, id: { type: "string" } }, required: ["kind", "id"], additionalProperties: false },
    effect: "delete",
    permission: "editorial.write",
    undo: "calendar_delete puts it back in the Trash",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const kind = str(args, "kind", 10);
      if (!isTrashKind(kind)) throw new ToolError("kind must be event, issue or series.");
      const recordId = id(args);
      const result = await restoreRecord(t.scope, kind, recordId);
      if (!result.ok) throw new ToolError(result.error);
      return { data: { message: kind === "series" ? `Series restored with ${result.events.length} occurrences.` : "Restored.", events: result.events, issues: result.issues }, targetType: `calendar_${kind}`, targetId: recordId };
    },
  },
];
