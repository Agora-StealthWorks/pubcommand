import { appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { canManagePublications } from "../../../../../modules/pubsetup/access";
import { EDITOR_FIELDS, EDITOR_ROLES, PUBLICATION_FIELDS, type FieldDef } from "../../../../../modules/pubsetup/fields";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { formFrom, linkEditorRecord, linkedEditorIds, roleOrLead, saveEditorRecord, savePublicationRecord, scheduleRefresh, unlinkEditorRecord, type PubsetupScope } from "../pubsetup/records";
import { pickBrand, scopeFor, type AgentContext } from "./context";
import { imageFromInput } from "./remote-image";
import { ToolError, requireEffect, UUID, str, type Tool } from "./tool-kit";
import { typeLabel } from "../publication-types/core";
import { loadPublicationTypes, typesOfSetupRecords } from "../publication-types/store";
import { savePublicationSchedule } from "../pubsetup/schedule";
import { canCalendarSettings } from "../promo-projects/calendar-access";
import { ITEM_CATEGORIES, parseItemCategory } from "../../../../../modules/editorial/categories";
import { HOLIDAY_RULES, SCHEDULE_KINDS, WEEKDAY_LONG, emptySchedule, hasSlots, type ScheduleKind, parseSchedules, scheduleSummary, schedulesWords, sendTimeLabel } from "../../../../../modules/editorial/schedule";

/** Pub type: a name or key from Console → Admin Settings → Publication types. Saved to the publication's Publications record. */
const pubTypeArg = { pub_type: { type: "string", description: "Its Pub type: a publication type name (Front-end, Back-end, Pro, Free…). Saved to its Publications record; an empty string clears it." } };

function withPubType(form: FormData, args: Record<string, unknown>): FormData {
  if (typeof args.pub_type === "string") form.set("publicationType", args.pub_type);
  return form;
}

/**
 * Publications and gurus (editors / experts) in Publication Setup, for AI agents.
 * Organization agents: in their organization, with Publication Setup admin rights
 * (pubsetup.manage), like a person. Platform agents: in any organization (organization
 * argument); changes need the Platform Admin level. Saves go through the same rules as
 * Settings → Publication Setup (features/pubsetup/records.ts); images are set on those pages.
 */

type Target = { scope: PubsetupScope; organizationName: string; brandName: string };

/**
 * `door: "schedule"` (set_publishing_schedule): the publishing schedule can also be changed by whoever can change
 * Calendar settings (canCalendarSettings), the same rule as Settings → Calendar → Publishing schedules.
 */
async function target(ctx: AgentContext, args: Record<string, unknown>, write: boolean, door?: "schedule"): Promise<Target> {
  if (ctx.scope === "platform") {
    if (write) requireEffect(ctx, "admin");
    const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
    if (!wanted) throw new ToolError("organization is required (slug or id).");
    const org = await rawPrisma().organization.findFirst({ where: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] }, select: { id: true, name: true } });
    if (!org) throw new ToolError(`No organization "${wanted}". Call list_organizations.`);
    const brands = await tenantDb(org.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
    const b = str(args, "brand", 100)?.trim().toLowerCase();
    const brand = b ? brands.find((x) => x.id === b || x.slug === b || x.name.toLowerCase() === b) : brands[0];
    if (!brand) throw new ToolError(b ? `No brand "${b}" in ${org.name}. Brands: ${brands.map((x) => x.name).join(", ")}.` : `${org.name} has no brands.`);
    return { scope: { organizationId: org.id, brandId: brand.id, actorId: ctx.agent.userId }, organizationName: org.name, brandName: brand.name };
  }
  if (args.organization) throw new ToolError("organization is only for platform agents. You work in your own organization.");
  const brand = pickBrand(ctx, args.brand);
  if (!brand) throw new ToolError(args.brand ? "No brand by that name you can work in. Call list_brands." : "This organization has no brands yet.");
  const allowed = canManagePublications(ctx.subject, scopeFor(ctx, brand.id)) || (door === "schedule" && canCalendarSettings(ctx.subject, ctx.organization.id));
  if (!allowed) {
    throw new ToolError(
      door === "schedule"
        ? "You do not have permission to change publishing schedules (pubsetup.manage in this brand, or Calendar settings: settings.manage or editorial.settings). Ask an admin to change your access in AI Agents MCP."
        : "You do not have permission for Publication Setup (pubsetup.manage, an admin right). Ask an admin to change your access in AI Agents MCP.",
    );
  }
  return { scope: { organizationId: ctx.organization.id, brandId: brand.id, actorId: ctx.agent.userId }, organizationName: ctx.organization.name, brandName: brand.name };
}

const available = (ctx: AgentContext) =>
  ctx.scope === "platform" || (ctx.subject.entitledModuleIds.includes("pubsetup") && ctx.brands.some((brand) => canManagePublications(ctx.subject, scopeFor(ctx, brand.id))));

/** Changes: Publication Setup is admin work, so the level gate (tools.ts) asks for the admin effect; target() checks again. */
const availableToChange = available;

/** set_publishing_schedule: Publication Setup managers, or people who can change Calendar settings (one rule with the page). */
const availableForSchedule = (ctx: AgentContext) => available(ctx) || (ctx.scope === "organization" && canCalendarSettings(ctx.subject, ctx.organization.id));

const where = {
  organization: { type: "string", description: "Platform agents only: the organization (slug or id)." },
  brand: { type: "string", description: "Brand id, slug or name (default: the first brand)." },
};

function fieldsJson(defs: readonly FieldDef[]) {
  return defs.map((def) => ({
    key: def.key,
    label: def.label,
    kind: def.kind,
    ...(def.required ? { required: true } : {}),
    ...(def.options ? { options: def.options } : {}),
    ...(def.columns ? { rows_of: def.columns.map((c) => c.key), max_rows: def.maxRows ?? 6 } : {}),
    ...(def.hint ? { hint: def.hint } : {}),
  }));
}

function values(defs: readonly FieldDef[], row: Record<string, unknown>) {
  return Object.fromEntries(defs.map((def) => [def.key, row[def.key] instanceof Date ? (row[def.key] as Date).toISOString().slice(0, 10) : (row[def.key] ?? null)]));
}

/** Keys no longer in the field list that agents may still send (frequency now follows the publishing schedule). */
const LEGACY_KEYS = new Set(["frequency"]);

function sentFields(args: Record<string, unknown>, defs: readonly FieldDef[]): Record<string, unknown> {
  const fields = args.fields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new ToolError("fields must be an object of field keys and values (see publication_fields).");
  const known = new Set(defs.map((d) => d.key));
  const unknown = Object.keys(fields).filter((key) => !known.has(key) && !LEGACY_KEYS.has(key));
  if (unknown.length) throw new ToolError(`Unknown fields: ${unknown.join(", ")}. Call publication_fields.`);
  return fields as Record<string, unknown>;
}

async function findPublication(t: Target, value: unknown) {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) throw new ToolError("publication is required (id, code, URL name or name).");
  const rows = await tenantDb(t.scope.organizationId).calendarPublication.findMany({ where: { brandId: t.scope.brandId } });
  const lower = wanted.toLowerCase();
  const pub = rows.find((p) => p.id === lower || p.code.toLowerCase() === lower || p.slug?.toLowerCase() === lower || p.name.toLowerCase() === lower);
  if (!pub) throw new ToolError(`No publication "${wanted}" in ${t.brandName}. Call list_publications.`);
  return pub;
}

/**
 * `frequency` sent to create_/update_publication: frequency follows the publishing schedule now. Without a schedule
 * that has slots, the text is kept as before (the old note); with one, it is left alone and the reply says so.
 */
async function legacyFrequency(t: Target, publicationId: string, args: Record<string, unknown>): Promise<string | null> {
  const fields = args.fields as Record<string, unknown> | undefined;
  if (!fields || !("frequency" in fields)) return null;
  const text = typeof fields.frequency === "string" ? fields.frequency.trim().slice(0, 120) : "";
  const db = tenantDb(t.scope.organizationId);
  const row = await db.calendarPublication.findFirst({ where: { id: publicationId }, select: { publishingSchedule: true } });
  if (hasSlots(parseSchedules(row?.publishingSchedule).issue)) return "frequency was not changed: it follows the publishing schedule. Use set_publishing_schedule.";
  await db.calendarPublication.updateMany({ where: { id: publicationId }, data: { frequency: text || null, updatedById: t.scope.actorId } });
  return "frequency saved as a note. Set a publishing schedule (set_publishing_schedule) so the Calendar's Planner shows its issues.";
}

function scheduleJson(pub: { frequency: string | null; publishingSchedule: unknown; scheduleWriterId: string | null }, writer: string | null) {
  // One schedule per category: issue, update, livestream (null: not scheduled).
  const all = parseSchedules(pub.publishingSchedule);
  const schedules = Object.fromEntries(
    ITEM_CATEGORIES.map((c) => {
      const s = all[c];
      // Biweekly: startsOn is the Monday of the first week that sends (also given as first_week_starting).
      return [c, s ? { ...s, summary: scheduleSummary(s), send_time_label: sendTimeLabel(s) || null, ...(s.kind === "biweekly" ? { first_week_starting: s.startsOn } : {}) } : null];
    }),
  );
  return {
    frequency: pub.frequency,
    summary: schedulesWords(all),
    schedules,
    usual_writer: writer,
  };
}

async function findGuru(t: Target, value: unknown) {
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) throw new ToolError("guru is required (id, URL name or name).");
  const rows = await tenantDb(t.scope.organizationId).pubEditor.findMany({ where: { brandId: t.scope.brandId } });
  const lower = wanted.toLowerCase();
  const guru = rows.find((g) => g.id === lower || g.slug.toLowerCase() === lower || g.name.toLowerCase() === lower);
  if (!guru) throw new ToolError(`No guru "${wanted}" in ${t.brandName}. Call list_gurus.`);
  return guru;
}

/** A guru photo from photo_url (fetched safely), or nothing. "" removes the photo. */
async function photoColumns(args: Record<string, unknown>): Promise<Record<string, string | Uint8Array | null>> {
  if (args.photo_url === undefined) return {};
  const address = str(args, "photo_url", 2000)?.trim() ?? "";
  if (!address) return { photoFilename: null, photoMime: null, photoData: null };
  const image = await imageFromInput(address, 3);
  return { photoFilename: image.filename, photoMime: image.mime, photoData: image.data };
}

const photoArg = { photo_url: { type: "string", description: "Public https address of the guru's photo (PNG, JPG, GIF, WebP or SVG, up to 3 MB). PubCommand downloads and keeps a copy. An empty string removes the photo." } };

const fieldsArg = { fields: { type: "object", description: "Field keys and values (see publication_fields). Lists take an array of strings; rows (offers, FAQ, links…) an array of objects." } };

export const PUBLICATION_TOOLS: Tool[] = [
  {
    name: "publication_fields",
    title: "Publication and guru fields",
    description: "The fields of a publication and of a guru (editor / expert) in Publication Setup: keys, kinds, required ones, choices, and row columns. Use these keys in create_/update_ publication and guru.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    effect: "read",
    available,
    run: async () => ({ data: { publication: fieldsJson(PUBLICATION_FIELDS), guru: fieldsJson(EDITOR_FIELDS), guru_roles: EDITOR_ROLES } }),
  },
  {
    name: "list_publications",
    title: "List publications",
    description: "A brand's publications (newsletters, services) in Publication Setup, with their gurus.",
    inputSchema: { type: "object", properties: { ...where, include_archived: { type: "boolean" } }, additionalProperties: false },
    effect: "read",
    available,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const db = tenantDb(t.scope.organizationId);
      const pubs = await db.calendarPublication.findMany({ where: { brandId: t.scope.brandId, ...(args.include_archived === true ? {} : { deletedAt: null }) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
      const links = await db.pubPublicationEditor.findMany({ where: { publicationId: { in: pubs.map((p) => p.id) } }, include: { editor: { select: { name: true } } } });
      // Pub type: the Publications record's type name, never a Publication Setup copy.
      const [typeKeys, types] = await Promise.all([typesOfSetupRecords(pubs.map((p) => p.id)), loadPublicationTypes()]);
      const pubTypes = new Map([...typeKeys].map(([id, key]) => [id, typeLabel(types, key)]));
      return {
        data: {
          brand: `${t.organizationName} · ${t.brandName}`,
          publications: pubs.map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            url_name: p.slug,
            status: p.status,
            pub_type: pubTypes.get(p.id) ?? null,
            frequency: p.frequency,
            archived: Boolean(p.deletedAt),
            gurus: links.filter((l) => l.publicationId === p.id).map((l) => `${l.editor.name} (${l.role})`),
          })),
        },
      };
    },
  },
  {
    name: "get_publication",
    title: "Get a publication",
    description: "One publication with every field and its gurus.",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string", description: "Id, code, URL name or name." } }, required: ["publication"], additionalProperties: false },
    effect: "read",
    available,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const pub = await findPublication(t, args.publication);
      const links = await tenantDb(t.scope.organizationId).pubPublicationEditor.findMany({ where: { publicationId: pub.id }, include: { editor: { select: { id: true, name: true } } }, orderBy: { sortOrder: "asc" } });
      const [typeKey, types] = await Promise.all([typesOfSetupRecords([pub.id]).then((m) => m.get(pub.id) ?? null), loadPublicationTypes()]);
      return { data: { id: pub.id, archived: Boolean(pub.deletedAt), fields: values(PUBLICATION_FIELDS, pub as unknown as Record<string, unknown>), frequency: pub.frequency, schedule_summary: schedulesWords(parseSchedules(pub.publishingSchedule)), pub_type: typeKey ? typeLabel(types, typeKey) : null, gurus: links.map((l) => ({ id: l.editor.id, name: l.editor.name, role: l.role })) }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
  {
    name: "create_publication",
    title: "Create a publication",
    description: "Add a publication to a brand. Required: name, code, status (active, launching, paused, retired) and color (#rrggbb). Other fields optional (see publication_fields). pub_type: its Pub type, set once its Publications record is made.",
    inputSchema: { type: "object", properties: { ...where, ...fieldsArg, ...pubTypeArg }, required: ["fields"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const sent = sentFields(args, PUBLICATION_FIELDS);
      const result = await savePublicationRecord(t.scope, withPubType(formFrom(PUBLICATION_FIELDS, { status: "active", color: "#1f2a44" }, sent), args), null);
      if (!result.ok) throw new ToolError(result.error);
      const note = await legacyFrequency(t, result.id, args);
      return { data: { id: result.id, name: result.name, brand: `${t.organizationName} · ${t.brandName}`, message: ["Publication created.", note].filter(Boolean).join(" ") }, targetType: "calendar_publication", targetId: result.id };
    },
  },
  {
    name: "update_publication",
    title: "Update a publication",
    description: "Change a publication. Send only the fields to change; the rest keep their values. pub_type changes its Pub type (on its Publications record).",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string" }, ...fieldsArg, ...pubTypeArg }, required: ["publication"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const pub = await findPublication(t, args.publication);
      const sent = args.fields === undefined && typeof args.pub_type === "string" ? {} : sentFields(args, PUBLICATION_FIELDS);
      const result = await savePublicationRecord(t.scope, withPubType(formFrom(PUBLICATION_FIELDS, pub as unknown as Record<string, unknown>, sent), args), pub.id);
      if (!result.ok) throw new ToolError(result.error);
      const note = await legacyFrequency(t, pub.id, args);
      return { data: { id: result.id, name: result.name, message: ["Publication saved.", note].filter(Boolean).join(" "), ...(result.warnings?.length ? { warnings: result.warnings } : {}) }, targetType: "calendar_publication", targetId: result.id };
    },
  },
  {
    name: "get_publishing_schedule",
    title: "Get a publishing schedule",
    description:
      "A publication's publishing schedules, one per category (schedules.issue, schedules.update, schedules.livestream; null when not scheduled): how often it sends, holiday rule, send time, plan-ahead weeks. Also the usual writer and the frequency word (from the issue schedule). The Calendar's Planner shows slots from them.",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string", description: "Id, code, URL name or name." } }, required: ["publication"], additionalProperties: false },
    effect: "read",
    available,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const pub = await findPublication(t, args.publication);
      const writer = pub.scheduleWriterId ? await tenantDb(t.scope.organizationId).pubEditor.findFirst({ where: { id: pub.scheduleWriterId }, select: { name: true } }) : null;
      return { data: { id: pub.id, name: pub.name, ...scheduleJson(pub, writer?.name ?? null) }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
  {
    name: "set_publishing_schedule",
    title: "Set a publishing schedule",
    description:
      "Set how often a publication sends issues, updates or livestreams: one schedule per category (category: issue by default, update, livestream). kind: daily (every day, weekends included; holidays default keep), weekdays (Mon–Fri), weekly (days), biweekly (every other week on days, counted from the week of starts_on, which defaults to this week), monthly (monthly: {nth 1-4 or -1 for last, weekday} or {day 1-31}), custom (dates), none. holidays: skip, next (move to the next business day) or keep (US market holidays). The frequency word follows the issue schedule. Replaces that category's whole schedule (its Add to Calendar switch is kept unless add_to_calendar is sent); the other categories are kept. add_to_calendar: true puts the slots on the Calendar as linked items that follow the schedule (items a person edited are kept).",
    inputSchema: {
      type: "object",
      properties: {
        ...where,
        publication: { type: "string", description: "Id, code, URL name or name." },
        category: { type: "string", enum: [...ITEM_CATEGORIES], description: "Which schedule: issue (default), update or livestream. Each is optional; kind none on an update or livestream removes it." },
        kind: { type: "string", enum: [...SCHEDULE_KINDS] },
        days: { type: "array", items: { type: "string" }, description: "Weekly and biweekly: weekday names (Monday…) or numbers 0 (Sunday)–6." },
        monthly: { type: "object", description: "Monthly: { nth: 1-4 or -1, weekday: name or 0-6 } or { day: 1-31 }." },
        dates: { type: "array", items: { type: "string" }, description: "Custom: YYYY-MM-DD dates." },
        holidays: { type: "string", enum: [...HOLIDAY_RULES] },
        send_time: { type: "string", description: "HH:MM, 24-hour." },
        time_zone: { type: "string", description: "IANA name, e.g. America/New_York (default)." },
        ahead_weeks: { anyOf: [{ type: "number" }, { type: "string", enum: ["indefinite"] }], description: "How far ahead the planner shows open slots: 1-26 weeks (default 2, weekly 4, biweekly 6, monthly 8), or \"indefinite\" (always the next one: a rolling schedule with no end; the planner shows only the next open slot, then the one after once it is filled, skipped or past)." },
        starts_on: { type: "string", description: "YYYY-MM-DD. Biweekly: the first week that sends (its Monday to Sunday; default this week). Other kinds: optional start." },
        ends_on: { type: "string" },
        note: { type: "string" },
        writer: { type: "string", description: "Usual writer: a guru (editor) of this brand, by id or name. Empty: nobody." },
        add_to_calendar: { type: "boolean", description: "Add to Calendar: put this schedule's slots on the Calendar as linked items (up to ahead_weeks; Indefinite: the next one). Left out: unchanged." },
        addToCalendar: { type: "boolean", description: "Same as add_to_calendar." },
      },
      required: ["publication", "kind"],
      additionalProperties: false,
    },
    effect: "admin",
    // Two doors (pubsetup.manage or Calendar settings), so no single `permission`: run checks both (target, door "schedule").
    area: "pubsetup",
    available: availableForSchedule,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true, "schedule");
      const pub = await findPublication(t, args.publication);
      const form = new FormData();
      const set = (key: string, value: unknown) => {
        if (value !== undefined && value !== null) form.set(key, String(value));
      };
      set("kind", args.kind);
      const dayNumber = (value: unknown) => {
        const named = WEEKDAY_LONG.findIndex((d) => d.toLowerCase().startsWith(String(value).trim().toLowerCase().slice(0, 3)));
        return typeof value === "number" ? value : /^\d$/.test(String(value)) ? Number(value) : named;
      };
      if (Array.isArray(args.days)) for (const d of args.days) form.append("days", String(dayNumber(d)));
      if (args.monthly && typeof args.monthly === "object") {
        const m = args.monthly as Record<string, unknown>;
        if (m.day !== undefined) {
          set("monthlyMode", "day");
          set("monthDay", m.day);
        } else {
          set("monthlyMode", "nth");
          set("nth", m.nth);
          set("monthWeekday", dayNumber(m.weekday));
        }
      }
      if (Array.isArray(args.dates)) set("dates", args.dates.join("\n"));
      set("holidays", args.holidays);
      set("sendTime", args.send_time);
      set("timeZone", args.time_zone);
      set("aheadWeeks", args.ahead_weeks ?? (args.kind === "none" || !SCHEDULE_KINDS.includes(args.kind as ScheduleKind) ? undefined : emptySchedule(args.kind as ScheduleKind).aheadWeeks));
      // An every-other-week schedule keeps its first week (its alternation) unless starts_on is sent.
      const stored = args.kind === "biweekly" && args.starts_on === undefined ? parseSchedules(pub.publishingSchedule)[parseItemCategory(String(args.category ?? "")) ?? "issue"] : null;
      set("startsOn", args.starts_on ?? (stored?.kind === "biweekly" ? stored.startsOn : undefined));
      set("endsOn", args.ends_on);
      set("note", args.note);
      // Which of its schedules (resolved below) keeps its "Add to Calendar" switch unless the call sends one.
      const sentSwitch = typeof args.add_to_calendar === "boolean" ? args.add_to_calendar : typeof args.addToCalendar === "boolean" ? args.addToCalendar : undefined;
      // Which of its schedules: issue (default), update or livestream. The others are kept.
      const category = args.category === undefined || args.category === null || args.category === "" ? "issue" : parseItemCategory(args.category);
      if (!category) throw new ToolError(`category must be one of: ${ITEM_CATEGORIES.join(", ")}.`);
      set("category", category);
      const addToCalendar = sentSwitch ?? Boolean(parseSchedules(pub.publishingSchedule)[category]?.addToCalendar);
      if (addToCalendar) set("addToCalendar", "on");
      // The usual writer (one per publication) changes only when writer is sent; "" clears it.
      if (typeof args.writer === "string") set("writerId", args.writer.trim() ? (await findGuru(t, args.writer)).id : "");
      const result = await savePublicationSchedule(t.scope, pub.id, form);
      if (!result.ok) throw new ToolError(result.error);
      return { data: { publication: pub.name, category, schedule: result.summary, message: "Publishing schedule saved." }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
  {
    name: "archive_publication",
    title: "Archive or restore a publication",
    description: "Archive a publication (it leaves every picker; old issues and stats keep it) or restore it.",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string" }, archived: { type: "boolean" } }, required: ["publication", "archived"], additionalProperties: false },
    effect: "delete",
    permission: "pubsetup.manage",
    undo: "archive_publication with archived: false",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const pub = await findPublication(t, args.publication);
      const archive = args.archived === true;
      await tenantDb(t.scope.organizationId).calendarPublication.updateMany({
        where: { id: pub.id },
        data: archive ? { deletedAt: new Date(), active: false, updatedById: t.scope.actorId } : { deletedAt: null, active: pub.status !== "retired", updatedById: t.scope.actorId },
      });
      await appendOrgAudit(t.scope.organizationId, { actorId: t.scope.actorId, action: archive ? "pubsetup.publication.archived" : "pubsetup.publication.restored", targetType: "calendar_publication", targetId: pub.id });
      scheduleRefresh(t.scope, [pub.id], await linkedEditorIds(t.scope.organizationId, pub.id));
      return { data: { publication: pub.name, archived: archive }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
  {
    name: "list_gurus",
    title: "List gurus",
    description: "A brand's gurus (editors, experts) in Publication Setup, with the publications they write for.",
    inputSchema: { type: "object", properties: { ...where, include_archived: { type: "boolean" } }, additionalProperties: false },
    effect: "read",
    available,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const db = tenantDb(t.scope.organizationId);
      const gurus = await db.pubEditor.findMany({ where: { brandId: t.scope.brandId, ...(args.include_archived === true ? {} : { deletedAt: null }) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
      const links = await db.pubPublicationEditor.findMany({ where: { editorId: { in: gurus.map((g) => g.id) } }, include: { publication: { select: { name: true } } } });
      return {
        data: {
          brand: `${t.organizationName} · ${t.brandName}`,
          gurus: gurus.map((g) => ({ id: g.id, name: g.name, url_name: g.slug, title: g.title, status: g.status, archived: Boolean(g.deletedAt), writes_for: links.filter((l) => l.editorId === g.id).map((l) => `${l.publication.name} (${l.role})`) })),
        },
      };
    },
  },
  {
    name: "get_guru",
    title: "Get a guru",
    description: "One guru (editor / expert) with every field and their publications.",
    inputSchema: { type: "object", properties: { ...where, guru: { type: "string", description: "Id, URL name or name." } }, required: ["guru"], additionalProperties: false },
    effect: "read",
    available,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const guru = await findGuru(t, args.guru);
      const links = await tenantDb(t.scope.organizationId).pubPublicationEditor.findMany({ where: { editorId: guru.id }, include: { publication: { select: { id: true, name: true } } } });
      return { data: { id: guru.id, archived: Boolean(guru.deletedAt), fields: values(EDITOR_FIELDS, guru as unknown as Record<string, unknown>), writes_for: links.map((l) => ({ id: l.publication.id, name: l.publication.name, role: l.role })) }, targetType: "pubsetup_editor", targetId: guru.id };
    },
  },
  {
    name: "create_guru",
    title: "Create a guru",
    description: "Add a guru (editor / expert) to a brand, with an optional photo_url. Required fields: name and status (active or inactive). Then link_guru to put them on publications.",
    inputSchema: { type: "object", properties: { ...where, ...fieldsArg, ...photoArg }, required: ["fields"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const sent = sentFields(args, EDITOR_FIELDS);
      const result = await saveEditorRecord(t.scope, formFrom(EDITOR_FIELDS, { status: "active" }, sent), null, await photoColumns(args));
      if (!result.ok) throw new ToolError(result.error);
      return { data: { id: result.id, name: result.name, brand: `${t.organizationName} · ${t.brandName}`, message: "Guru created." }, targetType: "pubsetup_editor", targetId: result.id };
    },
  },
  {
    name: "update_guru",
    title: "Update a guru",
    description: "Change a guru: send only the fields to change (the rest keep their values), and/or photo_url to set the photo.",
    inputSchema: { type: "object", properties: { ...where, guru: { type: "string" }, ...fieldsArg, ...photoArg }, required: ["guru"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const guru = await findGuru(t, args.guru);
      const sent = args.fields === undefined ? {} : sentFields(args, EDITOR_FIELDS);
      const result = await saveEditorRecord(t.scope, formFrom(EDITOR_FIELDS, guru as unknown as Record<string, unknown>, sent), guru.id, await photoColumns(args));
      if (!result.ok) throw new ToolError(result.error);
      return { data: { id: result.id, name: result.name, message: "Guru saved." }, targetType: "pubsetup_editor", targetId: result.id };
    },
  },
  {
    name: "link_guru",
    title: "Put a guru on a publication",
    description: "Make a guru write for a publication, with a role (lead, co-editor, contributor, analyst, guest). Linking again changes the role.",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string" }, guru: { type: "string" }, role: { type: "string", enum: [...EDITOR_ROLES] } }, required: ["publication", "guru"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const [pub, guru] = await Promise.all([findPublication(t, args.publication), findGuru(t, args.guru)]);
      const result = await linkEditorRecord(t.scope, pub.id, guru.id, roleOrLead(args.role));
      if (!result.ok) throw new ToolError(result.error);
      return { data: { publication: pub.name, guru: result.editor, role: result.role }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
  {
    name: "unlink_guru",
    title: "Take a guru off a publication",
    description: "Remove a guru from a publication (the guru and the publication stay).",
    inputSchema: { type: "object", properties: { ...where, publication: { type: "string" }, guru: { type: "string" } }, required: ["publication", "guru"], additionalProperties: false },
    effect: "admin",
    permission: "pubsetup.manage",
    available: availableToChange,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const [pub, guru] = await Promise.all([findPublication(t, args.publication), findGuru(t, args.guru)]);
      await unlinkEditorRecord(t.scope, pub.id, guru.id);
      return { data: { publication: pub.name, guru: guru.name, removed: true }, targetType: "calendar_publication", targetId: pub.id };
    },
  },
];
