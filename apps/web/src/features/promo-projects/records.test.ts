import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";

/**
 * Promo project saves against the local database: an edit keeps links the pickers no longer offer, the launch event
 * takes its hosts from the registry and is audited, and the Brain note is written only for a live promo.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));
vi.mock("../main-brain/learn", () => ({ learnUp: async () => undefined }));

const { loadProject } = await import("./data");
const { createProject, projectLinkOptions, updateProject } = await import("./records");
const { retireDraftCalendarPromoNotes, teachProject } = await import("./brain");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", user: "", publisher: "", pub: "", pub2: "", guru: "", guru2: "", project: "" };
const scope = () => ({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, userId: ids.user });
const input = (over: Record<string, unknown> = {}) => ({
  title: "Chip launch",
  publicationId: ids.pub,
  guruIds: [] as string[],
  format: null,
  targetedDate: null,
  launchDate: "2027-05-01",
  launchEstimated: false,
  notes: null,
  hotlistPageUrl: null,
  promoFileUrl: null,
  ...over,
});
/** What the edit form posts back: the loaded values, with one change. */
async function formInput(over: Record<string, unknown>) {
  const loaded = (await loadProject(ids.org, ids.project))!;
  const p = loaded.project;
  return {
    loaded,
    input: {
      title: loaded.promo.title,
      publicationId: loaded.promo.publicationRefId,
      guruIds: loaded.gurus.map((g) => g.id),
      format: p.format,
      targetedDate: p.targetedDate,
      launchDate: p.launchDate,
      launchEstimated: p.launchEstimated,
      notes: p.notes,
      hotlistPageUrl: p.hotlistPageUrl,
      promoFileUrl: p.promoFileUrl,
      ...over,
    },
  };
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.plan = (await db.plan.create({ data: { key: `ppr-${suffix}`, name: "Project records test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `PPR ${suffix}`, slug: `ppr-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Records brand", slug: `ppr-b-${suffix}` } })).id;
  ids.user = (await db.user.create({ data: { email: `ppr-${suffix}@example.com`, name: "Project editor" } })).id;
  ids.publisher = (await db.ispyPublisher.create({ data: { name: `PPR publisher ${suffix}`, linkedOrganizationId: ids.org } })).id;
  ids.pub = (await db.ispyPublication.create({ data: { publisherId: ids.publisher, name: `PPR pub ${suffix}`, code: `P${suffix.toUpperCase()}` } })).id;
  ids.pub2 = (await db.ispyPublication.create({ data: { publisherId: ids.publisher, name: `PPR pub two ${suffix}`, code: `Q${suffix.toUpperCase()}` } })).id;
  ids.guru = (await db.ispyGuru.create({ data: { name: `Guru One ${suffix}` } })).id;
  ids.guru2 = (await db.ispyGuru.create({ data: { name: `Guru Two ${suffix}` } })).id;
  await db.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.pub } });
  await db.ispyGuruPublication.create({ data: { guruId: ids.guru2, publicationId: ids.pub2 } });
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  await db.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  await db.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.guru2] } } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("promo project saves", () => {
  it("makes one audited launch event whose hosts are the publication's gurus in the registry", async () => {
    const writing = await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: null, name: "Writing" } });
    const made = await createProject(scope(), { ...input(), stageId: writing.id, copywriterIds: [] });
    if (!made.ok) throw new Error(made.error);
    ids.project = made.id;
    expect(made.launchEvent).toBe(true);
    const project = await db.promoProject.findUniqueOrThrow({ where: { id: ids.project } });
    const event = await db.calendarEvent.findUniqueOrThrow({ where: { id: project.launchEventId! } });
    // Hosts are registry guru links, not typed names.
    expect(event.hosts).toEqual([]);
    expect(event.publicationId).toBe(ids.pub);
    expect((await db.calendarEventGuru.findMany({ where: { eventId: event.id } })).map((g) => g.guruId)).toEqual([ids.guru]);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "calendar.event.created", targetId: event.id } })).toBe(1);
  });

  it("an edit that changes only the date keeps a publication and gurus the pickers no longer offer", async () => {
    // Pick guru two (linked to the other publication) on the promo, then take the publication out of the registry
    // and guru two off it: neither is offered any more.
    let { loaded, input: posted } = await formInput({ guruIds: [ids.guru2] });
    let saved = await updateProject(scope(), loaded, posted);
    expect(saved).toMatchObject({ ok: true });
    await db.ispyPublication.update({ where: { id: ids.pub }, data: { deletedAt: new Date() } });
    await db.ispyGuruPublication.deleteMany({ where: { guruId: ids.guru2 } });

    ({ loaded, input: posted } = await formInput({ launchDate: "2027-05-08" }));
    const options = await projectLinkOptions(ids.org, ids.brand, loaded);
    expect(options.publications.map((p) => p.id)).toContain(ids.pub);
    expect(options.gurus.map((g) => g.id)).toContain(ids.guru2);
    saved = await updateProject(scope(), loaded, posted);
    expect(saved).toMatchObject({ ok: true, changed: ["Launch date"] });
    const after = (await loadProject(ids.org, ids.project))!;
    expect(after.promo.publicationRefId).toBe(ids.pub);
    expect(after.gurus.map((g) => g.id)).toEqual([ids.guru2]);
    expect(after.project.launchDate).toBe("2027-05-08");
    await db.ispyPublication.update({ where: { id: ids.pub }, data: { deletedAt: null } });
  });

  it("keeps the launch event's date and hosts in step, audited", async () => {
    const project = await db.promoProject.findUniqueOrThrow({ where: { id: ids.project } });
    const event = await db.calendarEvent.findUniqueOrThrow({ where: { id: project.launchEventId! } });
    expect(event.eventDate?.toISOString().slice(0, 10)).toBe("2027-05-08");
    // The promo's own gurus win over the publication's.
    expect((await db.calendarEventGuru.findMany({ where: { eventId: event.id } })).map((g) => g.guruId)).toEqual([ids.guru2]);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "calendar.event.updated", targetId: event.id } })).toBeGreaterThanOrEqual(1);
  });

  it("teaches the Brain only once the promo is live, with no draft copy", async () => {
    const ref = `promo-project:${ids.project}`;
    expect(await teachProject({ organizationId: ids.org, projectId: ids.project, actorId: ids.user })).toBe("retired");
    expect(await db.knowledgePage.count({ where: { organizationId: ids.org, sourceRef: ref, deletedAt: null } })).toBe(0);
    const project = await db.promoProject.findUniqueOrThrow({ where: { id: ids.project } });
    // draft-promos: the test turns its own draft promo live.
    await db.promo.update({ where: { id: project.promoId }, data: { lifecycle: "live", visibility: null, visibilitySource: "default" } });
    expect(await teachProject({ organizationId: ids.org, projectId: ids.project, actorId: ids.user })).toBe("taught");
    const note = await db.knowledgePage.findFirstOrThrow({ where: { organizationId: ids.org, sourceRef: ref } });
    expect(note.title).toBe("Promo: Chip launch");
    expect(note.body).toContain("- **Stage:** Writing");
    expect(note.body).toContain(`Guru Two ${suffix}`);
    expect(note.brandId).toBe(ids.brand);
  });

  it("keeps one note per real thing: a switched-over project uses the old calendar promo's note, retired while a draft", async () => {
    const legacy = randomUUID();
    const writing = await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: null, name: "Writing" } });
    const made = await createProject(scope(), { ...input({ title: "Old calendar promo", launchDate: null }), stageId: writing.id, copywriterIds: [] });
    if (!made.ok) throw new Error(made.error);
    await db.promoProject.update({ where: { id: made.id }, data: { legacyCalendarPromoId: legacy } });
    const ref = `calendar-promo:${legacy}`;
    // The note the old Calendar wrote before the switch-over.
    const old = await db.knowledgePage.create({ data: { organizationId: ids.org, brandId: ids.brand, title: "Promo: Old calendar promo", slug: `old-${suffix}`, body: "old", source: "marketing-calendar", sourceRef: ref } });
    expect(await retireDraftCalendarPromoNotes(ids.org)).toBe(1);
    expect((await db.knowledgePage.findUniqueOrThrow({ where: { id: old.id } })).deletedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "brain.note.retired", targetId: old.id } })).toBe(1);
    // Done once: nothing more to retire.
    expect(await retireDraftCalendarPromoNotes(ids.org)).toBe(0);
    // Live: the same note comes back, refreshed; no second note.
    // draft-promos: the test turns its own draft promo live.
    await db.promo.update({ where: { id: made.promoId }, data: { lifecycle: "live", visibility: null, visibilitySource: "default" } });
    expect(await teachProject({ organizationId: ids.org, projectId: made.id, actorId: ids.user })).toBe("taught");
    const notes = await db.knowledgePage.findMany({ where: { organizationId: ids.org, sourceRef: { in: [ref, `promo-project:${made.id}`] } } });
    expect(notes.map((n) => [n.id, n.deletedAt])).toEqual([[old.id, null]]);
  });
});
