import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { platformTx } from "./entitlements";
import { tenantModelNames } from "./tenant";

/**
 * Joe's Live Boards tables (live_report_sources, live_order_snapshots) are platform tables: platform_only RLS, not on
 * the tenant client. Creates what it needs (no seed data).
 */

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

describe("Live Reporting tables", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const sourceId = `test-${suffix}`;
  const role = `pubcommand_live_${suffix}`;

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "inherit" });
    await platformTx(async (tx) => {
      await tx.liveReportSource.create({ data: { id: sourceId, name: "Test group" } });
      await tx.liveOrderSnapshot.create({ data: { sourceId, day: "2026-12-02", orders: 3, revenueCents: 12_345n, board: { revenue: 123.45 } } });
    });
  });

  afterAll(async () => {
    await platformTx((tx) => tx.liveReportSource.deleteMany({ where: { id: sourceId } }));
    await db.$executeRawUnsafe(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${role}'; EXECUTE 'DROP ROLE ${role}'; END IF; END $$;`);
    await db.$disconnect();
  });

  it("keeps the live tables off the tenant client", () => {
    expect(tenantModelNames()).not.toContain("LiveReportSource");
    expect(tenantModelNames()).not.toContain("LiveOrderSnapshot");
  });

  it("hides both tables from anyone without the platform bypass, even in raw SQL", async () => {
    await db.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`);
    const counts = (bypass: boolean) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
        if (bypass) await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
        const sources = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM live_report_sources WHERE id = '${sourceId}'`);
        const snaps = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM live_order_snapshots WHERE source_id = '${sourceId}'`);
        return { sources: Number(sources[0]!.n), snaps: Number(snaps[0]!.n) };
      });
    expect(await counts(false)).toEqual({ sources: 0, snaps: 0 });
    expect(await counts(true)).toEqual({ sources: 1, snaps: 1 });
  });

  it("seeds the six groups unlocked and not connected", async () => {
    const rows = await platformTx((tx) => tx.liveReportSource.findMany({ where: { id: { in: ["maha", "banyan", "paradigm", "oxford", "crowdability", "validea"] } } }));
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row.locked).toBe(false);
  });

  it("keeps one snapshot per group per day", async () => {
    await expect(platformTx((tx) => tx.liveOrderSnapshot.create({ data: { sourceId, day: "2026-12-02", board: {} } }))).rejects.toThrow();
  });
});
