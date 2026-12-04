import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

/**
 * Draft promos (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools") against the local database: a promo
 * project's draft promo is left out of the Promo Analyzer list and page, the Promo Model directory and agents; its
 * visibility reads as "draft" and cannot be changed; dedupe never plans, folds or moves a draft or a promo with a
 * project; registry merges and removals carry the Copy tools links; a brand fold moves big ideas and unsent platforms.
 * Creates its own organizations, registry and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listPromos, loadPromo } = await import("./data");
const { readPromoVisibility, setPromoVisibility, DraftVisibilityError } = await import("../promo-model/visibility");
const { visibilityOf } = await import("../promo-model/collection");
const { brandDirectoryRows } = await import("../promo-model/directory");
const { planDedupe, foldPromo, PROJECT_PROMO_REFUSAL } = await import("../promo-model/dedupe");
const { mergeGuruInto, mergePublicationInto } = await import("../ispy/merge");
const { bulkRemove, undoBulkRemove } = await import("../publications/bulk");
const { foldEmptyBrand } = await import("../publications/move-brand");
const { clearRegistryCache } = await import("../promo-model/registry-links");
const { runCopyImport } = await import("../promo-model/copy-import");
const { promosForCreativeCodes } = await import("../reporting/promo-links");

const sfx = randomBytes(4).toString("hex");
const S = sfx.toUpperCase();
const tag = `Drf${sfx}`;
const ids: Record<string, string> = {};
const COPY = `Dear Reader, ${"the same long promo copy about one stock that will change everything you know ".repeat(30)}`;

describe("draft promos", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `drf-${sfx}`, name: "Draft promo test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Draft Org ${S}`, slug: `drf-${sfx}`, planId: plan.id, seatLimit: 5 } });
    const user = await db.user.create({ data: { email: `drf-${sfx}@example.com`, name: "Draft staff" } });
    const brand = async (name: string, slug: string) => (await db.brand.create({ data: { organizationId: org.id, name, slug, niche: "finance" } })).id;
    Object.assign(ids, { plan: plan.id, org: org.id, user: user.id });
    ids.brand = await brand(`Main ${S}`, `drfm-${sfx}`);
    ids.keep = await brand(`Keep ${S}`, `drfk-${sfx}`);
    ids.old = await brand(`Old ${S}`, `drfo-${sfx}`);
    ids.busy = await brand(`Busy ${S}`, `drfb-${sfx}`);
    await db.$queryRaw`SELECT public.promo_project_stages_seed(${org.id}::uuid)`;
    ids.stage = (await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: org.id }, orderBy: { sortOrder: "asc" } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Draft House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.pubA = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Letter A ${S}`, code: `DA${S}` } })).id;
      ids.pubB = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Letter B ${S}`, code: `DB${S}` } })).id;
      ids.guru1 = (await tx.ispyGuru.create({ data: { name: `Guru One ${S}`, publisherId: ids.publisher } })).id;
      ids.guru2 = (await tx.ispyGuru.create({ data: { name: `Guru Two ${S}`, publisherId: ids.publisher } })).id;
      // One brand record: the registry brands share their organization brand's id.
      for (const [id, name] of [[ids.keep, `Keep ${S}`], [ids.old, `Old ${S}`], [ids.busy, `Busy ${S}`]] as const) {
        await tx.ispyBrand.create({ data: { id, publisherId: ids.publisher, name, linkedBrandId: id } });
      }
    });
    clearRegistryCache();
    const promo = (brandId: string, data: Record<string, unknown>) =>
      db.promo.create({ data: { organizationId: org.id, brandId, title: `${tag} promo`, sourceText: COPY, promoCode: `C${S}`, ...data } });
    const project = (promoId: string, brandId: string) => db.promoProject.create({ data: { organizationId: org.id, brandId, promoId, stageId: ids.stage } });
    ids.live1 = (await promo(ids.brand, { title: `${tag} live one` })).id;
    ids.live2 = (await promo(ids.brand, { title: `${tag} live two` })).id;
    // A launched promo with its project, and a draft (no copy, own organization only).
    ids.withProject = (await promo(ids.brand, { title: `${tag} launched` })).id;
    ids.withProjectProject = (await project(ids.withProject, ids.brand)).id;
    ids.draft = (await promo(ids.brand, { title: `${tag} draft`, sourceText: "", promoCode: null, lifecycle: "draft", visibility: "organization", visibilitySource: "draft" })).id;
    ids.draftProject = (await project(ids.draft, ids.brand)).id;
    // Creative codes: the draft's (planned) code and a live promo's.
    await db.promoCode.createMany({
      data: [
        { organizationId: org.id, promoId: ids.draft, kind: "creative", code: `DRF${S}-1`, codeKey: `DRF${S}1` },
        { organizationId: org.id, promoId: ids.live1, kind: "creative", code: `LIV${S}-1`, codeKey: `LIV${S}1` },
      ],
    });
    // The busy brand has a sent platform (a promo project with its promo): it can't be folded.
    ids.busyPromo = (await promo(ids.busy, { title: `${tag} busy draft`, sourceText: "", promoCode: null, lifecycle: "draft", visibility: "organization", visibilitySource: "draft" })).id;
    ids.busyProject = (await project(ids.busyPromo, ids.busy)).id;
    ids.busyPlatform = (await db.copyPlatform.create({ data: { organizationId: org.id, brandId: ids.busy, projectId: ids.busyProject, versionNo: 1, status: "sent", sentAt: new Date() } })).id;
    // Copy tools rows on the brand that will be folded, and on the main brand for the registry merges.
    ids.oldIdea = (await db.copyIdea.create({ data: { organizationId: org.id, brandId: ids.old, ownerId: user.id, title: `Old idea ${S}` } })).id;
    ids.oldPlatform = (await db.copyPlatform.create({ data: { organizationId: org.id, brandId: ids.old, authorId: user.id } })).id;
    ids.idea = (await db.copyIdea.create({ data: { organizationId: org.id, brandId: ids.brand, ownerId: user.id, title: `Idea ${S}`, publicationId: ids.pubA } })).id;
    ids.platformBoth = (await db.copyPlatform.create({ data: { organizationId: org.id, brandId: ids.brand, authorId: user.id, publicationId: ids.pubA } })).id;
    ids.platformOne = (await db.copyPlatform.create({ data: { organizationId: org.id, brandId: ids.brand, authorId: user.id } })).id;
    await db.copyPlatformGuru.createMany({
      data: [
        { organizationId: org.id, platformId: ids.platformBoth, guruId: ids.guru1 },
        { organizationId: org.id, platformId: ids.platformBoth, guruId: ids.guru2 },
        { organizationId: org.id, platformId: ids.platformOne, guruId: ids.guru1 },
      ],
    });
  });

  afterAll(async () => {
    const db = rawPrisma();
    await db.organization.deleteMany({ where: { id: ids.org } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru1!, ids.guru2!] } } });
      await tx.ispyBrand.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublication.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
    clearRegistryCache();
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("leaves a draft out of the Promo Analyzer list, its page and the Promo Model directory", async () => {
    const listed = (await listPromos(ids.org!, ids.brand!, tag)).map((p) => p.id);
    expect(listed).toContain(ids.live1);
    expect(listed).not.toContain(ids.draft);
    expect(await loadPromo(ids.org!, ids.brand!, ids.draft!, { console: true })).toBeNull();
    expect(await loadPromo(ids.org!, ids.brand!, ids.live1!, { console: true })).not.toBeNull();
    const rows = (await brandDirectoryRows(ids.org!, ids.brand!, { platform: true })).map((r) => r.id);
    expect(rows).toContain(ids.live1);
    expect(rows).not.toContain(ids.draft);
  });

  it("reports a draft's visibility as draft and refuses to change it", async () => {
    expect(await readPromoVisibility(ids.draft!)).toMatchObject({ value: "organization", source: "draft" });
    await expect(setPromoVisibility(ids.draft!, "all", null)).rejects.toBeInstanceOf(DraftVisibilityError);
    await expect(setPromoVisibility(ids.draft!, null, null)).rejects.toBeInstanceOf(DraftVisibilityError);
    expect(visibilityOf({ visibility: "organization", staffVisibility: "organization", defaultVisibility: "all", visibilitySource: "draft" })).toEqual({ value: "organization", source: "draft", defaultValue: "all" });
    expect(visibilityOf({ visibility: "all", staffVisibility: "all", defaultVisibility: "organization", visibilitySource: "staff" }).source).toBe("staff");
  });

  it("never plans a draft, and plans a promo with a project only as a winner", async () => {
    const plan = await planDedupe({ organizationIds: [ids.org!] });
    const named = new Set(plan.lines.flatMap((l) => [l.promoId, l.winnerId, l.otherId ?? null]));
    expect(named.has(ids.draft!)).toBe(false);
    const away = plan.lines.filter((l) => ["fold_copy", "merge", "fold_duplicate", "move"].includes(l.action)).map((l) => l.promoId);
    expect(away).not.toContain(ids.withProject);
  });

  it("refuses to fold a draft either way or a promo with a project away; a promo with a project may win", async () => {
    await expect(foldPromo(ids.draft!, ids.live1!)).rejects.toThrow(PROJECT_PROMO_REFUSAL);
    await expect(foldPromo(ids.live1!, ids.draft!)).rejects.toThrow(PROJECT_PROMO_REFUSAL);
    await expect(foldPromo(ids.withProject!, ids.live1!)).rejects.toThrow(PROJECT_PROMO_REFUSAL);
    const rows = await platformTx((tx) => tx.promo.findMany({ where: { id: { in: [ids.draft!, ids.live1!, ids.withProject!] } }, select: { mergedIntoId: true, deletedAt: true } }));
    expect(rows.every((r) => r.mergedIntoId === null && r.deletedAt === null)).toBe(true);
    // A live promo with a project wins: the other folds into it and the project stays with its promo.
    const won = await foldPromo(ids.live2!, ids.withProject!);
    expect(won.change.winnerId).toBe(ids.withProject);
    const [loser, proj] = await platformTx((tx) =>
      Promise.all([
        tx.promo.findUniqueOrThrow({ where: { id: ids.live2 }, select: { mergedIntoId: true } }),
        tx.promoProject.findUniqueOrThrow({ where: { id: ids.withProjectProject }, select: { promoId: true } }),
      ]),
    );
    expect(loser.mergedIntoId).toBe(ids.withProject);
    expect(proj.promoId).toBe(ids.withProject);
  });

  it("an import of a code a draft holds creates nothing, and Reporting never links a code to a draft", async () => {
    const result = await runCopyImport({
      dryRun: false,
      entries: [{ code: `DRF${S}-1`, codeKey: `DRF${S}1`, title: "Draft code", source: "testbed_full", text: COPY }],
      consoleOrganizationId: ids.org!,
      ownerOrganizationId: null,
    });
    expect(result).toMatchObject({ versionsAdded: 0, promosCreated: 0, skippedCodeElsewhere: 0, skippedDraftCode: 1 });
    const [versions, holders] = await platformTx((tx) =>
      Promise.all([tx.promoVersion.count({ where: { promoId: ids.draft } }), tx.promoCode.count({ where: { codeKey: `DRF${S}1` } })]),
    );
    expect(versions).toBe(0);
    expect(holders).toBe(1);
    const links = await promosForCreativeCodes([`DRF${S}-1`, `LIV${S}-1`], { organizationId: null });
    expect(links.has(`DRF${S}1`)).toBe(false);
    expect(links.get(`LIV${S}1`)?.promoId).toBe(ids.live1);
  });

  it("a guru merge moves copy platform gurus to the keeper, one row per platform", async () => {
    await platformTx((tx) => mergeGuruInto(tx, ids.guru1!, ids.guru2!));
    const rows = await platformTx((tx) => tx.copyPlatformGuru.findMany({ where: { platformId: { in: [ids.platformBoth!, ids.platformOne!] } }, select: { platformId: true, guruId: true } }));
    expect(rows.map((r) => `${r.platformId === ids.platformBoth ? "both" : "one"}:${r.guruId === ids.guru2 ? "2" : "1"}`).sort()).toEqual(["both:2", "one:2"]);
  });

  it("removing a guru takes it off copy platforms and Undo puts it back", async () => {
    const onPlatforms = () => platformTx((tx) => tx.copyPlatformGuru.count({ where: { guruId: ids.guru2 } }));
    expect(await onPlatforms()).toBe(2);
    const removed = await bulkRemove("guru", [ids.guru2!], ids.user!);
    expect(removed.removed.map((r) => r.id)).toEqual([ids.guru2]);
    expect(await onPlatforms()).toBe(0);
    await undoBulkRemove(removed.batch, ids.user!);
    expect(await onPlatforms()).toBe(2);
  });

  it("a publication merge moves big ideas and copy platforms; a removal clears them and Undo puts them back", async () => {
    await platformTx((tx) => mergePublicationInto(tx, ids.pubA!, ids.pubB!));
    const read = () =>
      platformTx(async (tx) => [
        (await tx.copyIdea.findUniqueOrThrow({ where: { id: ids.idea }, select: { publicationId: true } })).publicationId,
        (await tx.copyPlatform.findUniqueOrThrow({ where: { id: ids.platformBoth }, select: { publicationId: true } })).publicationId,
      ]);
    expect(await read()).toEqual([ids.pubB, ids.pubB]);
    const removed = await bulkRemove("publication", [ids.pubB!], ids.user!);
    expect(removed.removed.map((r) => r.id)).toEqual([ids.pubB]);
    expect(await read()).toEqual([null, null]);
    await undoBulkRemove(removed.batch, ids.user!);
    expect(await read()).toEqual([ids.pubB, ids.pubB]);
    // A platform sent between the removal and Undo reads its publication from its promo: Undo leaves it unlinked.
    const again = await bulkRemove("publication", [ids.pubB!], ids.user!);
    await platformTx((tx) => tx.copyPlatform.update({ where: { id: ids.platformBoth }, data: { projectId: ids.draftProject, versionNo: 1, status: "sent", sentAt: new Date() } }));
    await undoBulkRemove(again.batch, ids.user!);
    expect(await read()).toEqual([ids.pubB, null]);
  });

  it("a brand fold moves big ideas and unsent copy platforms; a brand with a promo project is refused", async () => {
    const refused = await foldEmptyBrand(ids.busy!, ids.keep!, ids.user!);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("promos") });
    expect(await platformTx((tx) => tx.copyPlatform.findUniqueOrThrow({ where: { id: ids.busyPlatform }, select: { brandId: true } }))).toEqual({ brandId: ids.busy });

    const folded = await foldEmptyBrand(ids.old!, ids.keep!, ids.user!);
    expect(folded).toMatchObject({ ok: true });
    const [idea, platform] = await platformTx((tx) =>
      Promise.all([
        tx.copyIdea.findUnique({ where: { id: ids.oldIdea }, select: { brandId: true } }),
        tx.copyPlatform.findUnique({ where: { id: ids.oldPlatform }, select: { brandId: true } }),
      ]),
    );
    expect(idea).toEqual({ brandId: ids.keep });
    expect(platform).toEqual({ brandId: ids.keep });
  });
});
