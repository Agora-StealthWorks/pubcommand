import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { runPromoModelBackfill, splitPromoCodes, TRAINING_READER_MODEL } from "./backfill";

/**
 * The promo-model.backfill job against the local database: codes split into creative + aliases, bucket and mail month
 * filled only when empty, one primary version per promo, console copies skipped, the 158 training readings imported
 * once per part, and a second run creates nothing. Creates its own organization, brand, promos and sales rows.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { org: "", plan: "", brand: "" };
const CODE = `BFX${suffix.toUpperCase()}`;
const COPY = "Dear Reader, the grid is about to change forever. ".repeat(20);
let createdV1 = false;

describe("splitPromoCodes", () => {
  it("keeps order, drops empties and duplicate keys", () => {
    expect(splitPromoCodes(" tpu-01, TPU01; abc\n\n,")).toEqual([
      { code: "tpu-01", codeKey: "TPU01" },
      { code: "abc", codeKey: "ABC" },
    ]);
    expect(splitPromoCodes(null)).toEqual([]);
  });
});

describe("promo-model.backfill", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    createdV1 = !(await platformTx((tx) => tx.promoModelVersion.findUnique({ where: { id: "v1" } })));
    const plan = await db.plan.create({ data: { key: `bf-${suffix}`, name: "Backfill test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `BF ${suffix}`, slug: `bf-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `bf-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    await platformTx((tx) =>
      tx.salesRecord.createMany({
        data: [
          { saleDate: new Date("2025-03-20T00:00:00Z"), creativeCode: `${CODE}-1`, vendor: "V1", pubType: "Front End", orders: 1, revenueCents: 100n, mailDate: new Date("2025-03-17T00:00:00Z") },
          { saleDate: new Date("2025-04-02T00:00:00Z"), creativeCode: `${CODE}-1`, vendor: "V2", pubType: "Front End", orders: 1, revenueCents: 100n, mailDate: new Date("2025-02-11T00:00:00Z") },
        ],
      }),
    );
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.salesRecord.deleteMany({ where: { creativeCode: `${CODE}-1` } });
      if (createdV1) await tx.promoModelVersion.deleteMany({ where: { id: "v1" } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("fills codes, bucket, mail month and versions once, skips copies and imports the training readings", async () => {
    const db = tenantDb(ids.org);
    const base = { organizationId: ids.org, brandId: ids.brand, analysisStatus: "DONE" as const };
    const main = await db.promo.create({ data: { ...base, title: "Grid letter", inputType: "docx", sourceText: COPY, promoType: "Front-end", promoCode: `${CODE}-1, ${CODE}-ALT; ${CODE}-1` } });
    const backend = await db.promo.create({ data: { ...base, title: "Bundle", inputType: "pdf", sourceText: COPY, promoType: "Backend / Mega-Bundle", promoCode: null } });
    const kept = await db.promo.create({ data: { ...base, title: "Already set", sourceText: COPY, promoType: "Front-end", bucket: "back_end" } });
    const empty = await db.promo.create({ data: { ...base, title: "Scanned", inputType: "scanned-pdf", sourceText: "  " } });
    const copy = await db.promo.create({ data: { ...base, title: "Copy", sourceText: COPY, promoType: "Front-end", promoCode: "COPYCODE", copiedFromId: main.id } });
    await db.promoPerformance.create({ data: { organizationId: ids.org, brandId: ids.brand, codeKey: `${CODE}IRIS`, promoCode: `${CODE}-IRIS`, promoId: main.id } });

    const first = await runPromoModelBackfill({ organizationIds: [ids.org] });
    expect(first).toMatchObject({
      organizations: 1, promos: 4, copiesSkipped: 1, versionsCreated: 3, emptyTextSkipped: 1,
      creativeCodes: 1, aliasCodes: 1, aliasCodesFromPerformance: 1, bucketsSet: 2, mailMonthsSet: 1,
    });

    const codes = await db.promoCode.findMany({ where: { promoId: main.id }, orderBy: { codeKey: "asc" } });
    expect(codes.map((c) => [c.kind, c.codeKey, c.source])).toEqual([
      ["creative", `${CODE}1`, "promo_code"],
      ["alias", `${CODE}ALT`, "promo_code"],
      ["alias", `${CODE}IRIS`, "performance"],
    ]);
    expect(await db.promoCode.count({ where: { promoId: copy.id } })).toBe(0);
    expect(await db.promoVersion.count({ where: { promoId: copy.id } })).toBe(0);
    expect(await db.promoVersion.count({ where: { promoId: empty.id } })).toBe(0);

    const after = await db.promo.findMany({ where: { id: { in: [main.id, backend.id, kept.id, copy.id] } }, select: { id: true, bucket: true, mailMonth: true, currentVersionId: true, organizationId: true, brandId: true } });
    const by = new Map(after.map((p) => [p.id, p]));
    expect(by.get(main.id)!.bucket).toBe("front_end");
    expect(by.get(main.id)!.mailMonth?.toISOString().slice(0, 10)).toBe("2025-02-01");
    expect(by.get(backend.id)!.bucket).toBe("back_end");
    expect(by.get(kept.id)!.bucket).toBe("back_end");
    expect(by.get(copy.id)!.bucket).toBeNull();
    expect(by.get(copy.id)!.currentVersionId).toBeNull();
    for (const p of after) expect([p.organizationId, p.brandId]).toEqual([ids.org, ids.brand]);

    const version = (await db.promoVersion.findFirst({ where: { promoId: main.id } }))!;
    expect(version).toMatchObject({ status: "live", source: "docx", isPrimary: true, label: "Primary copy", text: COPY });
    expect(version.copyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(by.get(main.id)!.currentVersionId).toBe(version.id);
    expect((await db.promoVersion.findFirst({ where: { promoId: backend.id } }))?.source).toBe("pdf_text");

    const training = await platformTx((tx) => tx.promoReading.groupBy({ by: ["part", "rubricVersion"], where: { readerModel: TRAINING_READER_MODEL, orgId: null, promoId: null }, _count: true }));
    expect(Object.fromEntries(training.map((t) => [`${t.part}:${t.rubricVersion}`, t._count]))).toEqual({ "r1:r1-v1": 158, "r2:r2-v1": 158, "opening:opening-v1": 158 });
    expect(first.trainingReadingsByPart).toEqual({ r1: 158, r2: 158, opening: 158 });
    const v1 = await platformTx((tx) => tx.promoModelVersion.findUniqueOrThrow({ where: { id: "v1" } }));
    expect(v1.metrics).toMatchObject({ final: 0.618, copyV3: 0.566, productAverage: 0.479 });
    expect(v1.artifactHash).toMatch(/^[0-9a-f]{64}$/);
    const sample = await platformTx((tx) => tx.promoReading.findFirstOrThrow({ where: { readerModel: TRAINING_READER_MODEL, part: "r1" } }));
    expect(JSON.stringify(sample.answers)).not.toMatch(/pull_rank|"pull"/);

    const second = await runPromoModelBackfill({ organizationIds: [ids.org] });
    expect(second).toMatchObject({
      versionsCreated: 0, creativeCodes: 0, aliasCodes: 0, aliasCodesFromPerformance: 0, bucketsSet: 0, mailMonthsSet: 0,
      trainingReadingsCreated: 0, trainingReadingsExisting: 474, modelVersionCreated: false, copiesSkipped: 1, versionsExisting: 3,
    });
    expect(await db.promoVersion.count({ where: { organizationId: ids.org } })).toBe(3);
  });
});
