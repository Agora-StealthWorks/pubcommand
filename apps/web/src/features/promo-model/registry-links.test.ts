import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { clearRegistryCache, loadRegistryIndex, refreshPromoTypes, runLinkRegistry, setOneLink, setPromoLinks } from "./registry-links";

/**
 * Promos ↔ the Publications registry against the local database: the link job fills empty links from legacy text,
 * opens review rows for what does not match, is idempotent, never overwrites a link and never touches links a person
 * set; a publication brings its publisher and its only guru; the promo type follows the publication's funnel unless
 * staff override it. Creates its own organization, promos and registry records.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { org: "", plan: "", brand: "", publisher: "", other: "", publication: "", multi: "", guru: "", guru2: "" };
const promoIds: Record<string, string> = {};

describe("promo registry links", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rl-${suffix}`, name: "Registry test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RL ${suffix}`, slug: `rl-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `rl-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `The Registry House ${S}`, type: "COMPETITOR" } })).id;
      ids.other = (await tx.ispyPublisher.create({ data: { name: `Other House ${S}`, type: "COMPETITOR" } })).id;
      ids.publication = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Registry Daily ${S}`, aliases: [`RD Letter ${S}`], code: `Q${S.slice(0, 5)}`, funnel: "back_end" } })).id;
      ids.multi = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Two Voices ${S}`, funnel: "front_end" } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Guru One ${S}`, aliases: [`G1 ${S}`], publisherId: ids.publisher } })).id;
      ids.guru2 = (await tx.ispyGuru.create({ data: { name: `Guru Two ${S}`, publisherId: ids.publisher } })).id;
      await tx.ispyGuruPublication.createMany({ data: [{ guruId: ids.guru, publicationId: ids.publication, role: "editor" }, { guruId: ids.guru, publicationId: ids.multi, role: "editor" }, { guruId: ids.guru2, publicationId: ids.multi, role: "editor" }] });
    });
    clearRegistryCache();
    const t = tenantDb(org.id);
    const make = async (key: string, data: Record<string, unknown>) => {
      promoIds[key] = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `${key} ${suffix}`, ...data } })).id;
    };
    // Legacy text that matches: publisher by name ("the" and case ignored), publication by alias, guru by alias.
    await make("match", { publisher: `registry house ${S}`, product: `rd letter ${S}`, gurus: [`g1 ${S}`] });
    // Text that matches nothing: review rows, never a new registry record.
    await make("unknown", { publisher: `Nobody Publishing ${S}`, product: `Mystery Letter ${S}`, gurus: [`Mystery Guru ${S}`] });
    // Links a person set (here: cleared on purpose): the job leaves them alone.
    await make("manual", { publisher: `registry house ${S}`, registryLinkSource: "staff", bucket: "front_end", bucketSource: "staff" });
    // A publisher already linked (to another publisher) is never overwritten.
    await make("linked", { publisher: `registry house ${S}`, publisherRefId: ids.other, registryLinkSource: "auto" });
    // Only a pub code in the product field: the publication brings its publisher and its only guru.
    await make("code", { product: `q${S.slice(0, 5)}` });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.guru2] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.other] } } });
    });
    clearRegistryCache();
  });

  const read = (id: string) =>
    platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id }, select: { publisherRefId: true, publicationRefId: true, bucket: true, bucketSource: true, registryLinkSource: true, guruLinks: { select: { guruId: true, source: true } } } }));

  it("links from legacy text, lists what does not match, and is idempotent", async () => {
    const all = Object.values(promoIds);
    const first = await runLinkRegistry({ promoIds: all });
    expect(first.promos).toBe(5);
    expect(first.skippedStaff).toBe(1);

    const match = await read(promoIds.match!);
    expect(match).toMatchObject({ publisherRefId: ids.publisher, publicationRefId: ids.publication, registryLinkSource: "auto", bucket: "back_end", bucketSource: "publication" });
    expect(match.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);

    const code = await read(promoIds.code!);
    expect(code).toMatchObject({ publisherRefId: ids.publisher, publicationRefId: ids.publication });
    expect(code.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);

    const unknown = await read(promoIds.unknown!);
    expect(unknown).toMatchObject({ publisherRefId: null, publicationRefId: null, guruLinks: [] });
    const reviews = await platformTx((tx) => tx.registryLinkReview.findMany({ where: { promoId: promoIds.unknown! }, select: { entityType: true, status: true, rawText: true } }));
    expect(reviews.map((r) => r.entityType).sort()).toEqual(["guru", "publication", "publisher"]);
    expect(reviews.every((r) => r.status === "open")).toBe(true);
    // Promo text never creates registry records.
    expect(await platformTx((tx) => tx.ispyPublisher.count({ where: { name: { contains: `Nobody Publishing ${S}` } } }))).toBe(0);

    // Never overwrites a link, never touches what a person set.
    expect((await read(promoIds.linked!)).publisherRefId).toBe(ids.other);
    expect(await read(promoIds.manual!)).toMatchObject({ publisherRefId: null, publicationRefId: null, bucket: "front_end", bucketSource: "staff" });

    const second = await runLinkRegistry({ promoIds: all });
    expect(second).toMatchObject({ publishersLinked: 0, publicationsLinked: 0, gurusLinked: 0, reviewsOpened: 0, typesChanged: 0 });
    expect(await platformTx((tx) => tx.registryLinkReview.count({ where: { promoId: promoIds.unknown! } }))).toBe(3);
  });

  it("a person's links: the publication brings its publisher and its only guru; several gurus are not guessed", async () => {
    const index = await loadRegistryIndex({ fresh: true });
    const stored = await platformTx((tx) => setPromoLinks(tx, index, promoIds.unknown!, { publisherId: ids.other, publicationId: ids.publication, guruIds: [] }, null));
    expect(stored).toEqual({ publisherId: ids.publisher, publicationId: ids.publication, guruIds: [ids.guru] });
    const after = await read(promoIds.unknown!);
    expect(after).toMatchObject({ registryLinkSource: "staff", bucket: "back_end", bucketSource: "publication" });
    expect(await platformTx((tx) => tx.registryLinkReview.count({ where: { promoId: promoIds.unknown!, status: "open" } }))).toBe(0);

    const multi = await platformTx((tx) => setPromoLinks(tx, index, promoIds.unknown!, { publisherId: null, publicationId: ids.multi, guruIds: [] }, null));
    expect(multi?.guruIds).toEqual([]);
    expect((await read(promoIds.unknown!)).guruLinks).toEqual([]);
  });

  it("the review list: a publisher that is not the linked publication's unlinks the publication", async () => {
    const index = await loadRegistryIndex({ fresh: true });
    await platformTx((tx) => setPromoLinks(tx, index, promoIds.unknown!, { publisherId: null, publicationId: ids.publication, guruIds: [] }, null));
    expect(await platformTx((tx) => setOneLink(tx, index, promoIds.unknown!, "publisher", ids.other!, null))).toBe(true);
    expect(await read(promoIds.unknown!)).toMatchObject({ publisherRefId: ids.other, publicationRefId: null });
  });

  it("the type follows the publication's funnel unless staff override it", async () => {
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.publication }, data: { funnel: "front_end" } }));
    expect(await platformTx((tx) => refreshPromoTypes(tx, [promoIds.match!]))).toBe(1);
    expect(await read(promoIds.match!)).toMatchObject({ bucket: "front_end", bucketSource: "publication" });
    await platformTx((tx) => tx.promo.update({ where: { id: promoIds.match! }, data: { bucket: "back_end", bucketSource: "staff" } }));
    expect(await platformTx((tx) => refreshPromoTypes(tx, [promoIds.match!]))).toBe(0);
    expect(await read(promoIds.match!)).toMatchObject({ bucket: "back_end", bucketSource: "staff" });
    const audits = await tenantDb(ids.org).auditLog.findMany({ where: { action: "promo.bucket_set", targetId: promoIds.match! } });
    expect(audits.some((a) => (a.metadata as { source?: string }).source === "publication")).toBe(true);
  });
});
