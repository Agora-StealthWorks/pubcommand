import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { syncCodesFromPromoCode } from "./codes";
import { promosForCreativeCodes } from "../reporting/promo-links";

/**
 * syncCodesFromPromoCode against the local database: the codes a capture or iSpy hand-off writes to promos.promo_code
 * become code records (first = creative, rest = aliases), so Reporting's ◆ finds the promo, and a changed code moves
 * them without touching codes from other sources. Creates its own organization, brand and promo.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { org: "", plan: "", brand: "" };
const CODE = `CAPX${suffix.toUpperCase()}`;

describe("syncCodesFromPromoCode", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `cap-${suffix}`, name: "Capture codes test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `CAP ${suffix}`, slug: `cap-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `cap-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("registers a captured promo's codes so Reporting links it, and follows a changed code", async () => {
    const db = tenantDb(ids.org);
    const promo = await db.promo.create({ data: { organizationId: ids.org, brandId: ids.brand, title: `${CODE}-1`, sourceText: "x", promoCode: `${CODE}-1,${CODE}-ALT` } });
    const codes = async () => (await db.promoCode.findMany({ where: { promoId: promo.id } })).map((c) => [c.kind, c.codeKey, c.source]).sort();

    await syncCodesFromPromoCode(ids.org, promo.id, `${CODE}-1,${CODE}-ALT`);
    await syncCodesFromPromoCode(ids.org, promo.id, `${CODE}-1,${CODE}-ALT`); // idempotent
    expect(await codes()).toEqual([
      ["alias", `${CODE}ALT`, "promo_code"],
      ["creative", `${CODE}1`, "promo_code"],
    ].sort());

    // Reporting's code, typed with spaces, finds the promo (the console sees every organization).
    const linked = await promosForCreativeCodes([`${CODE} - 1`], { organizationId: null });
    expect(linked.get(`${CODE}1`)?.promoId).toBe(promo.id);

    // A code from another source stays; the changed code replaces the creative and drops the old capture alias.
    await db.promoCode.create({ data: { organizationId: ids.org, promoId: promo.id, kind: "alias", code: `${CODE}-IRIS`, codeKey: `${CODE}IRIS`, source: "performance" } });
    await syncCodesFromPromoCode(ids.org, promo.id, `${CODE}-2`);
    expect(await codes()).toEqual([
      ["alias", `${CODE}IRIS`, "performance"],
      ["creative", `${CODE}2`, "promo_code"],
    ].sort());

    // No code: the creative row goes.
    await syncCodesFromPromoCode(ids.org, promo.id, null);
    expect(await codes()).toEqual([["alias", `${CODE}IRIS`, "performance"]]);
  });
});
