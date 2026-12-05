import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * The calendar tools against the local database: an organization agent works only in its own
 * organization's brands, with editorial.read to read and editorial.write to change; saves go through
 * the calendar's own save functions (audit rows, trash, restore). Brain teaching runs after the
 * response, so it is collected here and not run.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));

const { CALENDAR_TOOLS } = await import("./calendar-tools");
const { needsLinking } = await import("../calendar/needs-linking");
const { clearRegistryCache } = await import("../promo-model/registry-links");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", orgA: "", orgB: "", brandA: "", brandB: "", user: "", pub: "", editor: "", eventB: "", publisher: "", guru: "", setupPub: "" };
const CODE = `X${suffix.toUpperCase()}`;
const GURU = `Ann Guru ${suffix}`;
const tool = (name: string) => CALENDAR_TOOLS.find((t) => t.name === name)!;
const PERMISSION_MODULES = { "editorial.read": "editorial", "editorial.write": "editorial", "editorial.publish": "editorial" };

function orgCtx(permissions: string[], org: "A" | "B" = "A"): AgentContext {
  const organizationId = org === "A" ? ids.orgA : ids.orgB;
  const brand = org === "A" ? { id: ids.brandA, name: "Alpha Trader", slug: `alpha-${suffix}` } : { id: ids.brandB, name: "Beta Trader", slug: `beta-${suffix}` };
  return {
    scope: "organization",
    level: "custom", effects: ["read", "write", "delete", "admin"], accessFromRole: true,
    organization: { id: organizationId, slug: `cal-${org.toLowerCase()}-${suffix}`, name: `Cal ${org}` },
    origin: "http://localhost:3000",
    host: "localhost:3000",
    agent: { id: "agent", name: "Test agent", platform: "claude", userId: ids.user, ownerUserId: ids.user },
    tokenId: "token",
    brands: [brand],
    subject: {
      userId: ids.user,
      organizationId,
      roleId: "role",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: permissions.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "role" })),
      exclusions: [],
      entitledModuleIds: ["editorial"],
      permissionModules: PERMISSION_MODULES,
    },
  };
}

function platformCtx(allowAdminActions: boolean): AgentContext {
  return { ...orgCtx([]), scope: "platform", allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], brands: [] };
}

const RW = ["editorial.read", "editorial.write"];

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `cal-${suffix}`, name: "Calendar tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const orgA = await db.organization.create({ data: { name: `Cal A ${suffix}`, slug: `cal-a-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const orgB = await db.organization.create({ data: { name: `Cal B ${suffix}`, slug: `cal-b-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brandA = await db.brand.create({ data: { organizationId: orgA.id, name: "Alpha Trader", slug: `alpha-${suffix}` } });
  const brandB = await db.brand.create({ data: { organizationId: orgB.id, name: "Beta Trader", slug: `beta-${suffix}` } });
  const user = await db.user.create({ data: { email: `cal-${suffix}@example.com`, name: "Agent user" } });
  const pub = await db.calendarPublication.create({ data: { organizationId: orgA.id, brandId: brandA.id, code: "XAI", name: "Innovation Report" } });
  const editor = await db.pubEditor.create({ data: { organizationId: orgA.id, brandId: brandA.id, name: "Ann Editor", slug: `ann-${suffix}` } });
  // The registry: the organization's publisher, a publication with its guru, and the default promo project stages.
  const publisher = await db.ispyPublisher.create({ data: { name: `Cal publisher ${suffix}`, linkedOrganizationId: orgA.id } });
  const registryPub = await db.ispyPublication.create({ data: { publisherId: publisher.id, name: `Innovation Report ${suffix}`, code: CODE, linkedCalendarPublicationId: pub.id } });
  const guru = await db.ispyGuru.create({ data: { name: GURU } });
  await db.ispyGuruPublication.create({ data: { guruId: guru.id, publicationId: registryPub.id } });
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${orgA.id}::uuid)`;
  const eventB = await db.calendarEvent.create({ data: { organizationId: orgB.id, brandId: brandB.id, name: "Other org webinar", eventDate: new Date("2027-03-10T00:00:00Z") } });
  Object.assign(ids, { plan: plan.id, orgA: orgA.id, orgB: orgB.id, brandA: brandA.id, brandB: brandB.id, user: user.id, pub: registryPub.id, editor: editor.id, eventB: eventB.id, publisher: publisher.id, guru: guru.id, setupPub: pub.id });
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: [ids.orgA, ids.orgB] } } });
  if (ids.publisher) await db.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  if (ids.guru) await db.ispyGuru.deleteMany({ where: { id: ids.guru } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  pending.length = 0;
});

describe("calendar tools: who gets them", () => {
  it("are listed by permission: read tools with editorial.read, changes with editorial.write", () => {
    const reader = orgCtx(["editorial.read"]);
    expect(CALENDAR_TOOLS.filter((t) => toolOffered(reader, t)).map((t) => t.name).sort()).toEqual(["calendar_get", "calendar_list", "calendar_options", "calendar_trash"]);
    expect(CALENDAR_TOOLS.every((t) => toolOffered(orgCtx(RW), t))).toBe(true);
    expect(CALENDAR_TOOLS.some((t) => toolOffered(orgCtx([]), t))).toBe(false);
    const off = orgCtx(RW);
    off.subject = { ...off.subject, entitledModuleIds: [] };
    expect(CALENDAR_TOOLS.some((t) => toolOffered(off, t))).toBe(false);
    expect(CALENDAR_TOOLS.filter((t) => toolOffered(platformCtx(false), t)).every((t) => t.effect === "read")).toBe(true);
    expect(CALENDAR_TOOLS.every((t) => toolOffered(platformCtx(true), t))).toBe(true);
  });

  it("refuses changes without editorial.write, and an organization argument from an organization agent", async () => {
    await expect(tool("calendar_create").run(orgCtx(["editorial.read"]), { kind: "event", fields: { name: "Nope" } })).rejects.toThrow(/editorial.write/);
    await expect(tool("calendar_list").run(orgCtx([]), {})).rejects.toThrow(/editorial.read/);
    await expect(tool("calendar_list").run(orgCtx(RW), { organization: `cal-b-${suffix}` })).rejects.toThrow(/only for platform agents/);
    await expect(tool("calendar_create").run(platformCtx(false), { organization: `cal-a-${suffix}`, kind: "event", fields: { name: "Nope" } })).rejects.toThrow(/level does not let it make changes/);
    expect(await db.calendarEvent.count({ where: { organizationId: ids.orgA, name: "Nope" } })).toBe(0);
  });

  it("cannot see or touch another organization's items", async () => {
    await expect(tool("calendar_get").run(orgCtx(RW), { kind: "event", id: ids.eventB })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("calendar_update").run(orgCtx(RW), { kind: "event", id: ids.eventB, fields: { name: "Hijacked" } })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("calendar_delete").run(orgCtx(RW), { kind: "event", id: ids.eventB })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("calendar_get").run(orgCtx(RW), { kind: "event", id: ids.eventB, brand: `beta-${suffix}` })).rejects.toThrow(/No brand/);
    const list = (await tool("calendar_list").run(orgCtx(RW), { from: "2027-03-01", to: "2027-03-31" })).data as { events: { id: string }[] };
    expect(list.events.map((e) => e.id)).not.toContain(ids.eventB);
    const other = await db.calendarEvent.findUnique({ where: { id: ids.eventB } });
    expect(other).toMatchObject({ name: "Other org webinar", deletedAt: null });
  });
});

describe("calendar tools: events, issues and promos", () => {
  it("create, read back, update, move, trash and restore an event", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Bad dates", eventDate: "2027-03-10", eventEnd: "2027-03-01" } })).rejects.toThrow(/end is before/);
    await expect(tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Bad stage", stage: "Whenever" } })).rejects.toThrow(/stage must be one of/);
    await expect(tool("calendar_create").run(ctx, { kind: "event", fields: { title: "Wrong key" } })).rejects.toThrow(/Unknown event fields: title/);

    const made = await tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Spring webinar", stage: "Planned", marketingStart: "2027-03-01", eventDate: "2027-03-10", marketingEnd: "2027-03-12", startTime: "14:00", channels: ["Email", "Webinar"], hosts: ["Ann Editor"] } });
    const record = (made.data as { record: { id: string; name: string; eventDate: string; channels: string[]; startTime: string } }).record;
    expect(record).toMatchObject({ name: "Spring webinar", eventDate: "2027-03-10", startTime: "14:00", channels: ["Email", "Webinar"] });
    expect(made.targetType).toBe("calendar_event");
    expect(await db.auditLog.findFirst({ where: { organizationId: ids.orgA, action: "calendar.event.created", targetId: record.id } })).toMatchObject({ actorId: ids.user, targetType: "calendar_event" });
    expect(pending.length).toBeGreaterThan(0);

    const updated = (await tool("calendar_update").run(ctx, { kind: "event", id: record.id, fields: { offer: "Half off" } })).data as { record: { name: string; offer: string; channels: string[]; marketingStart: string } };
    expect(updated.record).toMatchObject({ name: "Spring webinar", offer: "Half off", channels: ["Email", "Webinar"], marketingStart: "2027-03-01" });

    const moved = (await tool("calendar_move").run(ctx, { kind: "event", id: record.id, date: "2027-03-17" })).data as { record: { marketingStart: string; eventDate: string; marketingEnd: string } };
    expect(moved.record).toMatchObject({ marketingStart: "2027-03-08", eventDate: "2027-03-17", marketingEnd: "2027-03-19" });

    const listed = (await tool("calendar_list").run(ctx, { from: "2027-03-15", to: "2027-03-20", kinds: ["event"] })).data as { events: { id: string }[]; issues: unknown[] };
    expect(listed.events.map((e) => e.id)).toContain(record.id);
    expect(listed.issues).toEqual([]);

    await tool("calendar_delete").run(ctx, { kind: "event", id: record.id });
    await expect(tool("calendar_get").run(ctx, { kind: "event", id: record.id })).rejects.toThrow(/trash/);
    const trash = (await tool("calendar_trash").run(ctx, {})).data as { trash: { id: string; kind: string }[] };
    expect(trash.trash).toContainEqual(expect.objectContaining({ id: record.id, kind: "event" }));
    await tool("calendar_restore").run(ctx, { kind: "event", id: record.id });
    expect(((await tool("calendar_get").run(ctx, { kind: "event", id: record.id })).data as { name: string }).name).toBe("Spring webinar");
    expect(await db.auditLog.count({ where: { organizationId: ids.orgA, targetId: record.id, action: { in: ["calendar.event.updated", "calendar.event.deleted", "calendar.event.restored"] } } })).toBe(4);
  });

  it("makes a repeating event series", async () => {
    const made = (await tool("calendar_create").run(orgCtx(RW), { kind: "event", fields: { name: "Weekly Q&A", eventDate: "2027-04-05", repeat: "weekly", repeatUntil: "2027-04-26" } })).data as { message: string; record: { series: { frequency: string } | null } };
    expect(made.message).toMatch(/3 more occurrences/);
    expect(made.record.series).toMatchObject({ frequency: "weekly" });
  });

  it("create and update an issue in one of the brand's publications", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "No pub", publicationCode: "NOPE" } })).rejects.toThrow(/Pick a publication/);
    const made = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "AI chips issue", publicationCode: "XAI", mailDate: "2027-03-11", subjectLines: ["One", "Two"], status: "Planned" } })).data as { record: { id: string; subjectLines: string[]; mailDate: string } };
    expect(made.record).toMatchObject({ mailDate: "2027-03-11", subjectLines: ["One", "Two"] });
    const changed = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { writer: "Ann" } })).data as { record: { writer: string; subjectLines: string[] } };
    expect(changed.record).toMatchObject({ writer: "Ann", subjectLines: ["One", "Two"] });
    const moved = (await tool("calendar_move").run(ctx, { kind: "issue", id: made.record.id, date: "2027-03-12" })).data as { record: { mailDate: string } };
    expect(moved.record.mailDate).toBe("2027-03-12");
    await tool("calendar_delete").run(ctx, { kind: "issue", id: made.record.id });
    expect(await db.calendarIssue.findUnique({ where: { id: made.record.id } })).toMatchObject({ deletedAt: expect.any(Date) });
  });

  it("create a promo project linked to the registry, never inventing gurus or stages", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "promo", fields: { name: "Ghost promo", gurus: ["Nobody Known"] } })).rejects.toThrow(/No guru/);
    await expect(tool("calendar_create").run(ctx, { kind: "promo", fields: { name: "Odd stage", stage: "Whenever" } })).rejects.toThrow(/stage must be one of/);
    const made = (await tool("calendar_create").run(ctx, { kind: "promo", fields: { name: "Chip launch", publication: CODE.toLowerCase(), gurus: [GURU], launchDate: "2027-05-01", stage: "Writing" } })).data as { message: string; record: { id: string; publication: { id: string }; gurus: string[]; launchEventId: string | null } };
    expect(made.record).toMatchObject({ publication: { id: ids.pub }, gurus: [GURU] });
    expect(made.record.launchEventId).toBeTruthy();
    const row = await db.promoProject.findUnique({ where: { id: made.record.id }, include: { promo: true } });
    expect(row?.promo).toMatchObject({ lifecycle: "draft", title: "Chip launch" });
    const updated = (await tool("calendar_update").run(ctx, { kind: "promo", id: made.record.id, fields: { stage: "Legal" } })).data as { changed: string[]; record: { stage: string; gurus: string[]; publication: { id: string } } };
    expect(updated.record).toMatchObject({ stage: "Legal", gurus: [GURU], publication: { id: ids.pub } });
    expect(updated.changed).toEqual(["Stage"]);
    const listed = (await tool("calendar_list").run(ctx, { from: "2027-04-25", to: "2027-05-05", kinds: ["promo"] })).data as { promos: { id: string }[] };
    expect(listed.promos.map((p) => p.id)).toContain(made.record.id);
    expect(await db.auditLog.count({ where: { organizationId: ids.orgA, targetId: made.record.id, action: { in: ["promo_project.created", "promo_project.stage_changed"] } } })).toBe(2);
    // Only the date changes: a guru no longer linked to the publication stays on the promo.
    await db.ispyGuruPublication.deleteMany({ where: { guruId: ids.guru } });
    const redated = (await tool("calendar_update").run(ctx, { kind: "promo", id: made.record.id, fields: { launchDate: "2027-05-03" } })).data as { changed: string[]; record: { gurus: string[]; publication: { id: string }; launchDate: string } };
    expect(redated.changed).toEqual(["Launch date"]);
    expect(redated.record).toMatchObject({ gurus: [GURU], publication: { id: ids.pub }, launchDate: "2027-05-03" });
    await db.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.pub } });
    await tool("calendar_delete").run(ctx, { kind: "promo", id: made.record.id });
    await expect(tool("calendar_get").run(ctx, { kind: "promo", id: made.record.id })).rejects.toThrow(/No promo project/);
  });

  it("platform agents work in the organization they name, changing only with admin changes", async () => {
    const out = (await tool("calendar_options").run(platformCtx(false), { organization: `cal-a-${suffix}` })).data as { publications: { code: string }[]; can_change: boolean };
    expect(out.publications.map((p) => p.code)).toEqual([CODE]);
    expect(out.can_change).toBe(false);
    const made = (await tool("calendar_create").run(platformCtx(true), { organization: `cal-a-${suffix}`, kind: "event", fields: { name: "Console-made event", eventDate: "2027-06-01" } })).data as { record: { id: string } };
    expect(await db.calendarEvent.findUnique({ where: { id: made.record.id } })).toMatchObject({ organizationId: ids.orgA, brandId: ids.brandA });
    await expect(tool("calendar_list").run(platformCtx(true), {})).rejects.toThrow(/organization is required/);
  });

  it("ids must be uuids", async () => {
    await expect(tool("calendar_get").run(orgCtx(RW), { kind: "event", id: randomUUID().slice(0, 10) })).rejects.toThrow(/id must be/);
  });
});

describe("calendar tools: registry links on events and issues", () => {
  const reg = { publisher: "", rivalPublisher: "", pub: "", list: "", guru: "", rival: "", pub2: "", list2: "", twin1: "", twin2: "" };

  beforeAll(async () => {
    // These tests count the organization's registry records: set aside the promo-project tests' publisher meanwhile.
    await db.ispyPublisher.update({ where: { id: ids.publisher }, data: { linkedOrganizationId: null } });
    await db.ispyPublication.update({ where: { id: ids.pub }, data: { linkedCalendarPublicationId: null } });
    clearRegistryCache();
    await platformTx(async (tx) => {
      reg.publisher = (await tx.ispyPublisher.create({ data: { name: `Cal House ${suffix}`, type: "INTERNAL", linkedOrganizationId: ids.orgA } })).id;
      reg.rivalPublisher = (await tx.ispyPublisher.create({ data: { name: `Cal Rival ${suffix}`, type: "COMPETITOR" } })).id;
      reg.pub = (await tx.ispyPublication.create({ data: { publisherId: reg.publisher, name: `Innovation Report ${suffix}`, code: "XAI", linkedCalendarPublicationId: ids.setupPub } })).id;
      reg.list = (await tx.ispyList.create({ data: { publisherId: reg.publisher, publicationId: reg.pub, name: `XAI Editorial ${suffix}` } })).id;
      reg.guru = (await tx.ispyGuru.create({ data: { name: `Cal Guru ${suffix}`, publisherId: reg.publisher, aliases: [`CG ${suffix}`] } })).id;
      reg.rival = (await tx.ispyGuru.create({ data: { name: `Rival Guru ${suffix}`, publisherId: reg.rivalPublisher } })).id;
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [reg.guru, reg.rival, reg.twin1, reg.twin2].filter(Boolean) } } });
      await tx.ispyList.deleteMany({ where: { id: { in: [reg.list, reg.list2].filter(Boolean) } } });
      await tx.ispyPublication.deleteMany({ where: { id: { in: [reg.pub, reg.pub2].filter(Boolean) } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [reg.publisher, reg.rivalPublisher] } } });
    });
    // Put the promo-project tests' publisher back.
    await db.ispyPublisher.update({ where: { id: ids.publisher }, data: { linkedOrganizationId: ids.orgA } });
    await db.ispyPublication.update({ where: { id: ids.pub }, data: { linkedCalendarPublicationId: ids.setupPub } });
  });

  it("lists the organization's own registry records in calendar_options", async () => {
    const out = (await tool("calendar_options").run(orgCtx(RW), {})).data as { registry: { publications: { id: string }[]; gurus: { id: string }[]; lists: { id: string }[] } };
    expect(out.registry.publications.map((p) => p.id)).toEqual([reg.pub]);
    expect(out.registry.gurus.map((g) => g.id)).toEqual([reg.guru]);
    expect(out.registry.lists.map((l) => l.id)).toEqual([reg.list]);
  });

  it("links an event's publication and host gurus by name or alias, and refuses unknown or other organizations' names", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Ghost", gurus: [`Rival Guru ${suffix}`] } })).rejects.toThrow(/No guru/);
    await expect(tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Ghost", publication: "NOPE" } })).rejects.toThrow(/No publication/);
    const made = (await tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Registry webinar", publication: "xai", gurus: [`cg ${suffix}`], hosts: ["Guest Person"] } })).data as {
      record: { id: string; publication: { id: string } | null; gurus: { id: string }[]; hosts: string[] };
    };
    expect(made.record).toMatchObject({ publication: { id: reg.pub }, gurus: [{ id: reg.guru }], hosts: ["Guest Person"] });
    // Changing another field keeps the links.
    const kept = (await tool("calendar_update").run(ctx, { kind: "event", id: made.record.id, fields: { offer: "50% off" } })).data as { record: { gurus: { id: string }[]; publication: { id: string } | null } };
    expect(kept.record).toMatchObject({ gurus: [{ id: reg.guru }], publication: { id: reg.pub } });
  });

  it("links an issue's guru and list, and turns a typed guru name into the link", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Bad list", publicationCode: "XAI", list: "No Such List" } })).rejects.toThrow(/No list/);
    const made = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Linked issue", publicationCode: "XAI", writer: `Cal Guru ${suffix}`, list: `XAI Editorial ${suffix}` } })).data as {
      record: { id: string; guru: { id: string } | null; writer: string | null; list: { id: string } | null; registryPublication: { id: string } | null };
    };
    expect(made.record).toMatchObject({ guru: { id: reg.guru }, writer: null, list: { id: reg.list }, registryPublication: { id: reg.pub } });
    const audit = await db.auditLog.findFirst({ where: { organizationId: ids.orgA, targetId: made.record.id, action: "calendar.issue.created" }, select: { metadata: true } });
    expect(audit?.metadata).toMatchObject({ guruId: reg.guru, listId: reg.list, type: "issue" });
  });

  it("takes and returns an issue's type (issue, update, livestream)", async () => {
    const ctx = orgCtx(RW);
    await expect(tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Bad type", publicationCode: "XAI", issueType: "Bonus" } })).rejects.toThrow(/issueType must be one of/);
    const made = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Live Q&A", publicationCode: "XAI", mailDate: "2027-02-03", issueType: "Livestream" } })).data as { record: { id: string; issueType: string } };
    expect(made.record.issueType).toBe("livestream");
    // An update that leaves issueType out keeps it.
    const kept = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { title: "Live Q&A (moved)" } })).data as { record: { issueType: string } };
    expect(kept.record.issueType).toBe("livestream");
    const changed = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { issueType: "update" } })).data as { record: { issueType: string } };
    expect(changed.record.issueType).toBe("update");
    const listed = (await tool("calendar_list").run(ctx, { from: "2027-02-01", to: "2027-02-05", kinds: ["issue"], issueType: "update" })).data as { issues: { id: string; issueType: string }[] };
    expect(listed.issues.map((i) => i.id)).toEqual([made.record.id]);
    const none = (await tool("calendar_list").run(ctx, { from: "2027-02-01", to: "2027-02-05", kinds: ["issue"], issueType: "livestream" })).data as { issues: unknown[] };
    expect(none.issues).toEqual([]);
  });

  it("keeps an issue's list to its publication, and clears it when the publication changes", async () => {
    const ctx = orgCtx(RW);
    const setup2 = await db.calendarPublication.create({ data: { organizationId: ids.orgA, brandId: ids.brandA, code: "XBK", name: "Backend Report" } });
    await platformTx(async (tx) => {
      reg.pub2 = (await tx.ispyPublication.create({ data: { publisherId: reg.publisher, name: `Backend Report ${suffix}`, code: "XBK", linkedCalendarPublicationId: setup2.id } })).id;
      reg.list2 = (await tx.ispyList.create({ data: { publisherId: reg.publisher, publicationId: reg.pub2, name: `XBK VIP ${suffix}` } })).id;
    });
    clearRegistryCache();
    // A list of another publication is refused, with the publication's own lists named.
    await expect(tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Wrong list", publicationCode: "XAI", list: `XBK VIP ${suffix}` } })).rejects.toThrow(/is a list of .*not of the issue's publication/);
    const made = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Moving issue", publicationCode: "XAI", list: reg.list } })).data as { record: { id: string; list: { id: string } | null } };
    expect(made.record.list?.id).toBe(reg.list);
    // Changing only the publication clears the old publication's list (rather than refusing the save).
    const moved = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { publicationCode: "XBK" } })).data as { record: { list: { id: string } | null } };
    expect(moved.record.list).toBeNull();
    const listed = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { list: `xbk vip ${suffix}` } })).data as { record: { list: { id: string } | null } };
    expect(listed.record.list?.id).toBe(reg.list2);
  });

  it("never guesses a name that matches several gurus: it stays as typed, on Needs linking", async () => {
    const ctx = orgCtx(RW);
    await platformTx(async (tx) => {
      reg.twin1 = (await tx.ispyGuru.create({ data: { name: `Twin One ${suffix}`, publisherId: reg.publisher, aliases: [`Twin ${suffix}`] } })).id;
      reg.twin2 = (await tx.ispyGuru.create({ data: { name: `Twin Two ${suffix}`, publisherId: reg.publisher, aliases: [`Twin ${suffix}`] } })).id;
    });
    clearRegistryCache();
    const event = (await tool("calendar_create").run(ctx, { kind: "event", fields: { name: "Twin webinar", gurus: [`Twin ${suffix}`, reg.guru] } })).data as {
      message: string;
      record: { id: string; gurus: { id: string }[]; hosts: string[] };
    };
    expect(event.message).toMatch(/not guessed/);
    expect(event.record).toMatchObject({ gurus: [{ id: reg.guru }], hosts: [`Twin ${suffix}`] });
    const issue = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Twin issue", publicationCode: "XAI", guru: `twin ${suffix}` } })).data as {
      message: string;
      record: { id: string; guru: { id: string } | null; writer: string | null };
    };
    expect(issue.message).toMatch(/not guessed/);
    expect(issue.record).toMatchObject({ guru: null, writer: `twin ${suffix}` });
    const items = await needsLinking(ids.orgA, ids.brandA);
    const ev = items.find((i) => i.id === event.record.id);
    expect(ev?.kind === "event" ? ev.names.map((n) => [n.name, [...n.candidates].sort()]) : null).toEqual([[`Twin ${suffix}`, [reg.twin1, reg.twin2].sort()]]);
    const iss = items.find((i) => i.id === issue.record.id);
    expect(iss?.kind === "issue" ? iss.writer?.name : null).toBe(`twin ${suffix}`);
  });
});

describe("calendar tools: content restrictions and Promo Launch", () => {
  it("lists the brand's content restrictions (Unlimited and Pro to start) and the item types", async () => {
    const data = (await tool("calendar_options").run(orgCtx(RW), {})).data as { choices: Record<string, unknown> };
    const key = Object.keys(data.choices).find((k) => k.startsWith("issue.restrictions"))!;
    expect((data.choices[key] as { name: string }[]).map((r) => r.name)).toEqual(["Unlimited", "Pro"]);
    const types = Object.entries(data.choices).find(([k]) => k.startsWith("issue.issueType"))![1];
    expect(types).toEqual(["issue", "update", "livestream", "promo_launch"]);
  });

  it("takes restrictions by name or id, returns them, refuses unknown names and never adds them to the list", async () => {
    const ctx = orgCtx(RW);
    const list = await db.calendarContentRestriction.findMany({ where: { brandId: ids.brandA }, orderBy: { sortOrder: "asc" } });
    const pro = list.find((r) => r.name === "Pro")!;
    await expect(tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Bad restriction", publicationCode: "XAI", restrictions: ["Platinum"] } })).rejects.toThrow(/Unknown content restriction: Platinum/);
    expect(await db.calendarContentRestriction.count({ where: { brandId: ids.brandA } })).toBe(2);
    const made = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Members letter", publicationCode: "XAI", mailDate: "2027-04-06", restrictions: ["unlimited", pro.id] } })).data as {
      record: { id: string; restrictions: { name: string }[] };
    };
    expect(made.record.restrictions.map((r) => r.name)).toEqual(["Unlimited", "Pro"]);
    // An update without restrictions keeps them; [] clears them.
    const kept = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { title: "Members letter (moved)" } })).data as { record: { restrictions: unknown[] } };
    expect(kept.record.restrictions).toHaveLength(2);
    const onlyPro = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { restrictions: ["Pro"] } })).data as { record: { restrictions: { name: string }[] } };
    expect(onlyPro.record.restrictions.map((r) => r.name)).toEqual(["Pro"]);
    const listed = (await tool("calendar_list").run(ctx, { from: "2027-04-01", to: "2027-04-10", kinds: ["issue"], restriction: "pro" })).data as { issues: { id: string; restrictions: string[] }[] };
    expect(listed.issues.map((i) => [i.id, i.restrictions])).toEqual([[made.record.id, ["Pro"]]]);
    const cleared = (await tool("calendar_update").run(ctx, { kind: "issue", id: made.record.id, fields: { restrictions: [] } })).data as { record: { restrictions: unknown[] } };
    expect(cleared.record.restrictions).toEqual([]);
    const audits = await db.auditLog.findMany({ where: { organizationId: ids.orgA, targetId: made.record.id, action: "calendar.issue.updated" }, select: { metadata: true } });
    expect(audits.some((a) => Array.isArray((a.metadata as { restrictionsRemoved?: unknown } | null)?.restrictionsRemoved))).toBe(true);
  });

  it("takes promo_launch as a type, and makes a new issue linked to a promo a Promo Launch by default", async () => {
    const ctx = orgCtx(RW);
    const promo = (await tool("calendar_create").run(ctx, { kind: "promo", fields: { name: `Launch promo ${suffix}`, stage: "Writing" } })).data as { record: { id: string } };
    const linked = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Launch send", publicationCode: "XAI", mailDate: "2027-05-04", promo: promo.record.id } })).data as { record: { issueType: string } };
    expect(linked.record.issueType).toBe("promo_launch");
    const picked = (await tool("calendar_create").run(ctx, { kind: "issue", fields: { title: "Promo update", publicationCode: "XAI", promo: promo.record.id, issueType: "update" } })).data as { record: { id: string; issueType: string } };
    expect(picked.record.issueType).toBe("update");
    const changed = (await tool("calendar_update").run(ctx, { kind: "issue", id: picked.record.id, fields: { issueType: "Promo Launch" } })).data as { record: { issueType: string } };
    expect(changed.record.issueType).toBe("promo_launch");
  });
});
