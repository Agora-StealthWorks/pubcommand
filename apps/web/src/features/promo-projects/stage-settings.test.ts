import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import { loadStageRows } from "./data";
import { adoptDefaultStageList, adoptOwnStageList, saveStageList } from "./stage-settings";

/**
 * Settings → Calendar → Promo project stages against the local database: a brand gets its own copy of the list, a
 * stage in use is removed only with a target, and going back to the organization default maps stages by name.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", user: "", project: "", deleted: "", other: "" };

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.plan = (await db.plan.create({ data: { key: `stg-${suffix}`, name: "Stages test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `Stages ${suffix}`, slug: `stg-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Stage brand", slug: `stg-b-${suffix}` } })).id;
  ids.user = (await db.user.create({ data: { email: `stg-${suffix}@example.com`, name: "Stage admin" } })).id;
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
  const legal = (await loadStageRows(ids.org)).find((s) => s.brandId === null && s.name === "Legal")!;
  const promo = await db.promo.create({
    data: { organizationId: ids.org, brandId: ids.brand, title: "Stage test promo", source: "promo_project", ownership: "internal", lifecycle: "draft", visibility: "organization", visibilitySource: "draft" },
  });
  ids.project = (await db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: promo.id, stageId: legal.id } })).id;
  // A project taken off the Calendar, also in Legal: never asked about, it follows the live ones.
  const gone = await db.promo.create({
    data: { organizationId: ids.org, brandId: ids.brand, title: "Gone promo", source: "promo_project", ownership: "internal", lifecycle: "draft", visibility: "organization", visibilitySource: "draft" },
  });
  ids.deleted = (await db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: gone.id, stageId: legal.id, deletedAt: new Date() } })).id;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  if (ids.user) await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const stageOf = async (id = ids.project) => (await db.promoProject.findUniqueOrThrow({ where: { id }, include: { stage: true } })).stage;

describe("promo project stages by brand", () => {
  it("gives a brand its own copy of the default list; its projects keep their stage name", async () => {
    expect(await adoptOwnStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user })).toEqual({ ok: true, moved: 2 });
    // A second click (or one racing it) changes nothing.
    expect(await adoptOwnStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user })).toEqual({ ok: true, moved: 0 });
    const stage = await stageOf();
    expect(stage).toMatchObject({ name: "Legal", brandId: ids.brand });
    const own = (await loadStageRows(ids.org)).filter((s) => s.brandId === ids.brand);
    expect(own.map((s) => s.name)).toHaveLength(10);
    expect(await db.auditLog.count({ where: { organizationId: ids.org, action: "promo_project_stages.own_list" } })).toBe(1);
  });

  it("removes a stage in use only with a target stage, and records the move", async () => {
    const own = (await loadStageRows(ids.org)).filter((s) => s.brandId === ids.brand).sort((a, b) => a.sortOrder - b.sortOrder);
    const kept = own.filter((s) => s.name !== "Legal");
    const rows = kept.map((s) => ({ id: s.id, name: s.name === "Writing" ? "Drafting" : s.name, color: s.color, isLaunch: s.isLaunch, opensCopy: s.opensCopy, isClosed: s.isClosed, autoAnalyze: s.autoAnalyze }));
    const legal = own.find((s) => s.name === "Legal")!;
    const writing = own.find((s) => s.name === "Writing")!;
    const refused = await saveStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, rows, targets: {} });
    // Only the live project counts.
    expect(refused).toMatchObject({ ok: false, needsMapping: [{ id: legal.id, name: "Legal", projects: 1 }] });
    expect((await stageOf()).name).toBe("Legal");

    const saved = await saveStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, rows, targets: { [legal.id]: writing.id } });
    expect(saved).toEqual({ ok: true, moved: 1 });
    expect(await stageOf()).toMatchObject({ id: writing.id, name: "Drafting" });
    expect(await stageOf(ids.deleted)).toMatchObject({ id: writing.id });
    const history = await db.promoProjectActivity.findMany({ where: { projectId: ids.project, kind: "stage_changed" } });
    expect(history.map((h) => [h.fromValue, h.toValue])).toEqual([["Legal", "Drafting"]]);
  });

  it("refuses a list with two launch stages or duplicate names", async () => {
    const own = (await loadStageRows(ids.org)).filter((s) => s.brandId === ids.brand);
    const rows = own.map((s) => ({ id: s.id, name: s.name, color: s.color, isLaunch: true, opensCopy: s.opensCopy, isClosed: s.isClosed, autoAnalyze: s.autoAnalyze }));
    expect(await saveStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, rows, targets: {} })).toMatchObject({ ok: false, error: expect.stringMatching(/Only one stage/) });
  });

  it("removes a stage only a deleted project uses without asking (it goes to the first stage)", async () => {
    const own = (await loadStageRows(ids.org)).filter((s) => s.brandId === ids.brand).sort((a, b) => a.sortOrder - b.sortOrder);
    const cub = own.find((s) => s.name === "CUB")!;
    await db.promoProject.update({ where: { id: ids.deleted }, data: { stageId: cub.id } });
    const rows = own.filter((s) => s.id !== cub.id).map((s) => ({ id: s.id, name: s.name, color: s.color, isLaunch: s.isLaunch, opensCopy: s.opensCopy, isClosed: s.isClosed, autoAnalyze: s.autoAnalyze }));
    expect(await saveStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, rows, targets: {} })).toEqual({ ok: true, moved: 0 });
    expect((await stageOf(ids.deleted)).name).toBe("Idea");
  });

  it("goes back to the default list, asking where a renamed stage's projects go", async () => {
    const asked = await adoptDefaultStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, picked: {} });
    expect(asked).toMatchObject({ ok: false, needsMapping: [{ name: "Drafting", projects: 1 }] });
    const drafting = await stageOf();
    const writing = (await loadStageRows(ids.org)).find((s) => s.brandId === null && s.name === "Writing")!;
    expect(await adoptDefaultStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, picked: { [drafting.id]: writing.id } })).toEqual({ ok: true, moved: 1 });
    expect(await stageOf()).toMatchObject({ id: writing.id, brandId: null });
    expect(await stageOf(ids.deleted)).toMatchObject({ name: "Idea", brandId: null });
    expect((await loadStageRows(ids.org)).some((s) => s.brandId === ids.brand)).toBe(false);
  });

  it("skips projects already on a default stage when a brand goes back to the default list", async () => {
    const defaults = (await loadStageRows(ids.org)).filter((s) => s.brandId === null);
    await adoptOwnStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user });
    // A project left on a default stage (e.g. written by an older save) must not crash the switch back.
    await db.promoProject.update({ where: { id: ids.project }, data: { stageId: defaults.find((s) => s.name === "Legal")!.id } });
    // Nothing live to move: the project stays where it is, the deleted one goes back quietly.
    expect(await adoptDefaultStageList({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user, picked: {} })).toEqual({ ok: true, moved: 0 });
    expect(await stageOf()).toMatchObject({ name: "Legal", brandId: null });
    expect((await stageOf(ids.deleted)).brandId).toBeNull();
  });
});

describe("stage settings never leave a draft promo on the launch stage", () => {
  const b = { brand: "", project: "", promoTitle: `Not live yet ${suffix}` };
  const own = async () => (await loadStageRows(ids.org)).filter((x) => x.brandId === b.brand).sort((x, y) => x.sortOrder - y.sortOrder);
  const defaults = async () => (await loadStageRows(ids.org)).filter((x) => x.brandId === null).sort((x, y) => x.sortOrder - y.sortOrder);
  const row = (x: Awaited<ReturnType<typeof own>>[number], over: Partial<{ isLaunch: boolean }> = {}) => ({ id: x.id, name: x.name, color: x.color, isLaunch: x.isLaunch, opensCopy: x.opensCopy, isClosed: x.isClosed, autoAnalyze: x.autoAnalyze, ...over });

  beforeAll(async () => {
    b.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Launch guard brand", slug: `stg-l-${suffix}` } })).id;
    const legal = (await defaults()).find((x) => x.name === "Legal")!;
    const promo = await db.promo.create({
      data: { organizationId: ids.org, brandId: b.brand, title: b.promoTitle, source: "promo_project", ownership: "internal", lifecycle: "draft", visibility: "organization", visibilitySource: "draft" },
    });
    b.project = (await db.promoProject.create({ data: { organizationId: ids.org, brandId: b.brand, promoId: promo.id, stageId: legal.id } })).id;
  });

  it("a brand's own list: a draft project that sat on the default launch stage lands on the stage before it", async () => {
    const complete = (await defaults()).find((x) => x.isLaunch)!;
    await db.promoProject.update({ where: { id: b.project }, data: { stageId: complete.id } });
    expect(await adoptOwnStageList({ organizationId: ids.org, brandId: b.brand, actorId: ids.user })).toMatchObject({ ok: true });
    const list = await own();
    const at = await stageOf(b.project);
    expect(at.isLaunch).toBe(false);
    expect(at.id).toBe(list[list.findIndex((x) => x.isLaunch) - 1]!.id);
  });

  it("removing a stage refuses the launch stage as the target of projects that aren't live yet", async () => {
    const list = await own();
    const legal = list.find((x) => x.name === "Legal")!;
    await db.promoProject.update({ where: { id: b.project }, data: { stageId: legal.id } });
    const launch = list.find((x) => x.isLaunch)!;
    const rows = list.filter((x) => x.id !== legal.id).map((x) => row(x));
    const refused = await saveStageList({ organizationId: ids.org, brandId: b.brand, actorId: ids.user, rows, targets: { [legal.id]: launch.id } });
    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(/^Pick another stage: 1 project isn't live yet/) });
    expect((await stageOf(b.project)).id).toBe(legal.id);
  });

  it("marking another stage as the launch stage is refused while promos that aren't live yet sit on it", async () => {
    const list = await own();
    const legal = list.find((x) => x.name === "Legal")!;
    const rows = list.map((x) => row(x, { isLaunch: x.id === legal.id }));
    const refused = await saveStageList({ organizationId: ids.org, brandId: b.brand, actorId: ids.user, rows, targets: {} });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining(`"Legal" can't become the launch stage`) });
    expect(refused.ok ? "" : refused.error).toContain(b.promoTitle);
    expect((await own()).find((x) => x.isLaunch)!.name).toBe("Complete");
  });

  it("back to the organization's list: a draft project picked onto the launch stage goes to the stage before it", async () => {
    const legal = (await own()).find((x) => x.name === "Legal")!;
    const defs = await defaults();
    const launch = defs.find((x) => x.isLaunch)!;
    expect(await adoptDefaultStageList({ organizationId: ids.org, brandId: b.brand, actorId: ids.user, picked: { [legal.id]: launch.id } })).toMatchObject({ ok: true });
    const at = await stageOf(b.project);
    expect(at).toMatchObject({ brandId: null, isLaunch: false });
    expect(at.id).toBe(defs[defs.indexOf(launch) - 1]!.id);
  });
});
