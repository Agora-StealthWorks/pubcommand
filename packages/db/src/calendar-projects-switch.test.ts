import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

/**
 * Migration 20261206100000_calendar_settings_projects: stage lists per brand, the organization default copy platform
 * email, and the switch-over from calendar_promos to promo projects (promo_projects_from_calendar, run by the
 * migration; a second run changes nothing).
 */
describe("calendar settings by brand and the switch-over to promo projects", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const ids = { plan: "", org: "", brand: "", brand2: "", user: "", role: "", publisher: "", publication: "", guru: "", setup: "", editor: "", analyzer: "" };
  const cps = { future: "", past: "", linked: "", odd: "", deleted: "", cancelled: "", tabled: "", idea: "", dupe: "", twin: "", noWriters: "", elsewhere: "", launchedTwin: "", crossBrand: "" };
  const existing = { dupe: "", twinA: "", twinB: "" };
  const run = async () => (await db.$queryRaw<{ n: number }[]>`SELECT public.promo_projects_from_calendar(${ids.org}::uuid) AS n`)[0]!.n;
  const project = (calendarPromoId: string) =>
    db.promoProject.findFirst({ where: { legacyCalendarPromoId: calendarPromoId }, include: { promo: { include: { guruLinks: true } }, stage: true, people: true, activity: true } });

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    ids.plan = (await db.plan.create({ data: { key: `cps-${suffix}`, name: "CPS", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `CPS ${suffix}`, slug: `cps-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "B1", slug: `b1-${suffix}`, niche: "finance" } })).id;
    ids.brand2 = (await db.brand.create({ data: { organizationId: ids.org, name: "B2", slug: `b2-${suffix}`, niche: "finance" } })).id;
    ids.user = (await db.user.create({ data: { email: `cps-${suffix}@example.com`, name: "Wanda Writer" } })).id;
    ids.role = (await db.role.create({ data: { organizationId: ids.org, name: "Editor", slug: `editor-${suffix}` } })).id;
    await db.membership.create({ data: { organizationId: ids.org, userId: ids.user, roleId: ids.role } });
    ids.publisher = (await db.ispyPublisher.create({ data: { name: `Pub ${suffix}` } })).id;
    ids.guru = (await db.ispyGuru.create({ data: { name: `Guru ${suffix}` } })).id;
    const o = { organizationId: ids.org, brandId: ids.brand };
    ids.setup = (await db.calendarPublication.create({ data: { ...o, code: "XAI", name: "Innovation Report" } })).id;
    ids.publication = (await db.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Publication ${suffix}`, code: `X${suffix.toUpperCase()}`, linkedCalendarPublicationId: ids.setup } })).id;
    ids.editor = (await db.pubEditor.create({ data: { ...o, name: "Matt", slug: `matt-${suffix}`, ispyGuruId: ids.guru } })).id;
    await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
    ids.analyzer = (await db.promo.create({ data: { ...o, title: "Analyzer promo" } })).id;

    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
    const cp = async (data: Record<string, unknown>) => (await db.calendarPromo.create({ data: { ...o, ...data } as never })).id;
    cps.future = await cp({ name: "Future", stage: "writing", launchDate: day(30), calendarPublicationId: ids.setup, writers: ["wanda writer", "Freelance Fred"], gurus: ["Typed Guru"] });
    await db.calendarPromoEditor.create({ data: { organizationId: ids.org, calendarPromoId: cps.future, editorId: ids.editor } });
    await db.calendarPromoActivity.create({ data: { organizationId: ids.org, promoId: cps.future, kind: "stage", field: "Stage", fromValue: "Idea", toValue: "Writing" } });
    cps.past = await cp({ name: "Past", stage: "Legal", launchDate: day(-10) });
    cps.linked = await cp({ name: "Linked", stage: "Complete", legacyPromoId: ids.analyzer });
    cps.odd = await cp({ name: "Odd stage", stage: "Waiting on guru" });
    cps.deleted = await cp({ name: "Deleted", deletedAt: new Date() });
    // Closed and idea promos whose launch date passed never went out: they stay drafts.
    cps.cancelled = await cp({ name: "Cancelled one", stage: "Cancelled", launchDate: day(-20) });
    cps.tabled = await cp({ name: "Tabled one", stage: "Tabled", launchDate: day(-20) });
    cps.idea = await cp({ name: "Idea one", stage: "Idea", launchDate: day(-20) });
    // One promo already has this title and publication (no project): it is reused, not copied.
    existing.dupe = (await db.promo.create({ data: { ...o, title: "Chip Launch", publicationRefId: ids.publication, publisherRefId: ids.publisher } })).id;
    cps.dupe = await cp({ name: "  chip launch ", stage: "Writing", calendarPublicationId: ids.setup });
    // Two promos with the same title in the brand: none is picked.
    existing.twinA = (await db.promo.create({ data: { ...o, title: "Twin promo" } })).id;
    existing.twinB = (await db.promo.create({ data: { ...o, title: "Twin promo" } })).id;
    cps.twin = await cp({ name: "Twin promo", stage: "Writing", launchDate: day(-5) });
    // The same title only in another brand: none is linked either.
    await db.promo.create({ data: { organizationId: ids.org, brandId: ids.brand2, title: "Elsewhere promo" } });
    cps.elsewhere = await cp({ name: "Elsewhere promo", stage: "Writing" });
    // Two matches at the launch stage: "already launched".
    await db.promo.create({ data: { ...o, title: "Launched twin" } });
    await db.promo.create({ data: { ...o, title: "Launched twin" } });
    cps.launchedTwin = await cp({ name: "Launched twin", stage: "Complete" });
    // The analyzer promo it came from is in another brand: the project follows it, with a note.
    const crossPromo = (await db.promo.create({ data: { organizationId: ids.org, brandId: ids.brand2, title: "Moved promo" } })).id;
    cps.crossBrand = await cp({ name: "Moved promo", stage: "Writing", legacyPromoId: crossPromo });
    // Writers stored as NULL (older rows).
    cps.noWriters = await cp({ name: "No writers", stage: "Writing" });
    await db.$executeRaw`UPDATE calendar_promos SET writers = NULL WHERE id = ${cps.noWriters}::uuid`;
    await db.calendarEvent.create({ data: { ...o, name: "Launch", calendarPromoId: cps.future } });
    await db.calendarIssue.create({ data: { ...o, title: "Teaser", publicationCode: "XAI", calendarPromoId: cps.future } });
  });

  afterAll(async () => {
    if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
    if (ids.publisher) await db.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    if (ids.guru) await db.ispyGuru.deleteMany({ where: { id: ids.guru } });
    if (ids.user) await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.$disconnect();
  });

  it("makes one project per live calendar promo, once", async () => {
    expect(await run()).toBe(13);
    expect(await run()).toBe(0);
    expect(await project(cps.deleted)).toBeNull();
    expect(await db.promoProject.count({ where: { organizationId: ids.org } })).toBe(13);
  });

  it("creates a draft promo for an upcoming calendar promo, linked to the registry publication and gurus", async () => {
    const p = (await project(cps.future))!;
    expect(p.promo.title).toBe("Future");
    expect(p.promo.lifecycle).toBe("draft");
    expect(p.promo.visibility).toBe("organization");
    expect(p.promo.visibilitySource).toBe("draft");
    expect(p.promo.publicationRefId).toBe(ids.publication);
    expect(p.promo.publisherRefId).toBe(ids.publisher);
    expect(p.promo.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);
    expect(p.stage.name).toBe("Writing");
    expect(p.stage.brandId).toBeNull();
    expect(p.people.map((x) => [x.userId, x.role])).toEqual([[ids.user, "copywriter"]]);
    const kinds = p.activity.map((a) => a.kind).sort();
    expect(kinds).toEqual(["imported", "stage_changed"]);
    const note = p.activity.find((a) => a.kind === "imported")!.note!;
    expect(note).toContain("Freelance Fred");
    expect(note).toContain("Typed Guru");
    expect(await db.calendarEvent.count({ where: { calendarPromoId: cps.future, promoProjectId: p.id } })).toBe(1);
    expect(await db.calendarIssue.count({ where: { calendarPromoId: cps.future, promoProjectId: p.id } })).toBe(1);
  });

  it("makes a promo whose launch date has passed live, reuses the analyzer promo, and maps unknown stages", async () => {
    const past = (await project(cps.past))!;
    expect(past.promo.lifecycle).toBe("live");
    expect(past.promo.visibility).toBeNull();
    expect(past.promo.visibilitySource).toBe("default");
    const linked = (await project(cps.linked))!;
    expect(linked.promoId).toBe(ids.analyzer);
    expect(linked.stage.name).toBe("Complete");
    // 8 promos existed (analyzer, Chip Launch, the twins, Elsewhere, the launched twins, Moved); 10 new ones (the dupe,
    // the linked one and the moved one are reused).
    expect(await db.promo.count({ where: { organizationId: ids.org } })).toBe(18);
    const odd = (await project(cps.odd))!;
    expect(odd.stage.name).toBe("Idea");
    expect(odd.activity.find((a) => a.kind === "imported")!.note).toContain('"Waiting on guru"');
  });

  it("keeps cancelled, tabled and idea promos as drafts even when their launch date has passed", async () => {
    for (const id of [cps.cancelled, cps.tabled, cps.idea]) {
      const p = (await project(id))!;
      expect(p.promo.lifecycle).toBe("draft");
      expect(p.promo.visibilitySource).toBe("draft");
    }
    expect((await project(cps.cancelled))!.stage.name).toBe("Cancelled");
    expect((await project(cps.idea))!.stage.name).toBe("Idea");
  });

  it("reuses the one promo with the same title and publication, and links none when several match", async () => {
    const dupe = (await project(cps.dupe))!;
    expect(dupe.promoId).toBe(existing.dupe);
    expect(await db.promo.count({ where: { organizationId: ids.org, title: { equals: "chip launch", mode: "insensitive" } } })).toBe(1);
    const twin = (await project(cps.twin))!;
    expect([existing.twinA, existing.twinB]).not.toContain(twin.promoId);
    expect(twin.promo.lifecycle).toBe("draft");
    expect(twin.activity.find((a) => a.kind === "imported")!.note).toContain('2 promo(s) called "Twin promo" already exist: none was linked. Pick the right one before launch.');
  });

  it("links no promo when the title is only in another brand, and says so", async () => {
    const p = (await project(cps.elsewhere))!;
    expect(p.brandId).toBe(ids.brand);
    expect(p.promo.title).toBe("Elsewhere promo");
    expect(p.promo.brandId).toBe(ids.brand);
    expect(p.activity.find((a) => a.kind === "imported")!.note).toContain("(some in another brand)");
  });

  it("words an ambiguous match at the launch stage as already launched", async () => {
    const p = (await project(cps.launchedTwin))!;
    expect(p.promo.lifecycle).toBe("draft");
    expect(p.activity.find((a) => a.kind === "imported")!.note).toContain("Already launched: pick the matching promo.");
  });

  it("notes when the project's brand differs from the calendar promo's", async () => {
    const p = (await project(cps.crossBrand))!;
    expect(p.brandId).toBe(ids.brand2);
    expect(p.activity.find((a) => a.kind === "imported")!.note).toContain("in another brand");
  });

  it("handles a calendar promo whose writers are NULL", async () => {
    const p = (await project(cps.noWriters))!;
    expect(p.people).toEqual([]);
    expect(p.stage.name).toBe("Writing");
  });

  it("keeps stage names unique and one launch stage per list, with a brand's own list beside the default", async () => {
    const base = { organizationId: ids.org, color: "#000000" };
    await db.promoProjectStage.create({ data: { ...base, brandId: ids.brand2, name: "Idea", sortOrder: 0 } });
    await db.promoProjectStage.create({ data: { ...base, brandId: ids.brand2, name: "Live", sortOrder: 1, isLaunch: true } });
    await expect(db.promoProjectStage.create({ data: { ...base, brandId: ids.brand2, name: "Idea", sortOrder: 2 } })).rejects.toThrow();
    await expect(db.promoProjectStage.create({ data: { ...base, brandId: ids.brand2, name: "Also live", sortOrder: 2, isLaunch: true } })).rejects.toThrow();
    await expect(db.promoProjectStage.create({ data: { ...base, brandId: null, name: "Idea", sortOrder: 20 } })).rejects.toThrow();
    // The seed only looks at the default list.
    expect((await db.$queryRaw<{ n: number }[]>`SELECT public.promo_project_stages_seed(${ids.org}::uuid) AS n`)[0]!.n).toBe(0);
  });

  it("removes a brand with its own stages and its projects", async () => {
    const stage = await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: ids.brand2, name: "Idea" } });
    const promo = await db.promo.create({ data: { organizationId: ids.org, brandId: ids.brand2, title: "B2 promo" } });
    await db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand2, promoId: promo.id, stageId: stage.id } });
    await db.brand.delete({ where: { id: ids.brand2 } });
    expect(await db.promoProjectStage.count({ where: { brandId: ids.brand2 } })).toBe(0);
    expect(await db.promoProject.count({ where: { brandId: ids.brand2 } })).toBe(0);
  });

  it("keeps one organization default copy platform email per kind", async () => {
    const t = { organizationId: ids.org, brandId: null, kind: "copy-platform", subject: "S", body: "B" };
    await db.calendarEmailTemplate.create({ data: t });
    await expect(db.calendarEmailTemplate.create({ data: t })).rejects.toThrow();
    await db.calendarEmailTemplate.create({ data: { ...t, brandId: ids.brand } });
  });
});
