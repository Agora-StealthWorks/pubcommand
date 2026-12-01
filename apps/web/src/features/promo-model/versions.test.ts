import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { loadModelArtifact } from "./artifacts";
import { baselineOf, ensureModelVersions, FORMATTING_TRAITS_EXPERIMENT, loadTrackedVersions, metricsFromArtifact } from "./versions";

/**
 * Boot registration of the promo model versions against the local database: v1 and v1.2 registered, v1.2 made the
 * production version (v1 retired), the formatting-traits experiment recorded once, and a second boot changes nothing.
 * Restores whatever version and experiment rows were there before (audit entries stay).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

type VersionRow = { id: string; status: string; promotedAt: Date | null; metrics: unknown };
let before: VersionRow[] = [];
let hadExperiment = false;

const experimentCount = () =>
  platformTx(async (tx) => {
    const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM promo_model_experiments WHERE config->>'key' = ${FORMATTING_TRAITS_EXPERIMENT.key}`;
    return Number(row?.n ?? 0);
  });

describe("promo model versions at boot", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    before = await platformTx((tx) => tx.promoModelVersion.findMany({ select: { id: true, status: true, promotedAt: true, metrics: true } }));
    hadExperiment = (await experimentCount()) > 0;
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      if (!hadExperiment) await tx.$executeRaw`DELETE FROM promo_model_experiments WHERE config->>'key' = ${FORMATTING_TRAITS_EXPERIMENT.key}`;
      const kept = new Set(before.map((row) => row.id));
      await tx.promoModelVersion.deleteMany({ where: { id: { in: ["v1", "v1.2"].filter((id) => !kept.has(id)) } } });
      // Put the statuses back: first clear production, then restore each row as it was.
      await tx.promoModelVersion.updateMany({ where: { id: { in: [...kept] } }, data: { status: "candidate" } });
      for (const row of before) await tx.promoModelVersion.update({ where: { id: row.id }, data: { status: row.status, promotedAt: row.promotedAt, metrics: row.metrics as object } });
    });
  });

  it("registers v1.2 with its five-period test, makes it production and records the experiment once", async () => {
    await ensureModelVersions();
    const rows = await platformTx((tx) => tx.promoModelVersion.findMany({ where: { id: { in: ["v1", "v1.2"] } } }));
    const v1 = rows.find((row) => row.id === "v1")!;
    const v12 = rows.find((row) => row.id === "v1.2")!;
    expect(v12.status).toBe("production");
    expect(v12.promotedAt).toBeInstanceOf(Date);
    expect(v1.status).not.toBe("production");
    expect(await platformTx((tx) => tx.promoModelVersion.count({ where: { status: "production" } }))).toBe(1);

    const art = await loadModelArtifact("v1.2");
    expect(v12.metrics).toMatchObject({ final: metricsFromArtifact(art).final, frontEnd: expect.any(Number), backEnd: expect.any(Number), validation: { cuts: art.validation!.cuts } });
    expect(v12.config).toMatchObject({ version: "v1.2", droppedTraits: art.droppedTraits, traitCount: 58 });
    expect(baselineOf(v1.metrics)).toMatchObject({ final: 0.618, frontEnd: 0.558, backEnd: 0.435 });

    expect(await experimentCount()).toBe(1);
    const experiment = await platformTx((tx) => tx.promoModelExperiment.findFirstOrThrow({ where: { config: { path: ["key"], equals: FORMATTING_TRAITS_EXPERIMENT.key } } }));
    expect(experiment.hypothesis).toMatch(/transcript/);
    expect(experiment.metrics).toMatchObject({ decision: "adopted", adopted: true, v1: { final: expect.any(Number) }, "v1.2": { final: expect.any(Number), copy: expect.any(Number), productAverage: expect.any(Number) } });
    expect(experiment.n).toBe(158);

    const tracked = await platformTx((tx) => loadTrackedVersions(tx));
    expect(tracked[0]).toMatchObject({ id: "v1.2", status: "production", baseline: { final: metricsFromArtifact(art).final } });
    expect(tracked.find((v) => v.id === "v1")?.baseline?.final).toBe(0.618);
  });

  it("changes nothing on a second boot", async () => {
    expect(await ensureModelVersions()).toEqual({ created: [], promoted: null, experiments: [] });
    expect(await experimentCount()).toBe(1);
  });
});
