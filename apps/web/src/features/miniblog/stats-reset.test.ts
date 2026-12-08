import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { loadOnePostStats, loadPostTraffic, loadSiteTotals } from "./stats";

vi.mock("server-only", () => ({}));

/**
 * Reset stats on a Mini-Blog post against the local database: views and clicks from before
 * `stats_reset_at` stop counting in the post's stats, its traffic tables and the Mini-Blog
 * totals, another post is not touched, and clearing the reset brings them back (nothing is
 * deleted). Creates its own organization.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { org: "", plan: "", site: "", post: "", other: "", link: "" };

describe("Mini-Blog reset stats", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `sr-${suffix}`, name: "Stats reset test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SR ${suffix}`, slug: `sr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Reset Brand", slug: `sr-${suffix}` } });
    const t = tenantDb(org.id);
    const site = await t.textSite.create({ data: { organizationId: org.id, brandId: brand.id, name: "Reset Blog", slug: `sr-${suffix}`, programName: "Reset Blog", companyName: "Reset Brand" } });
    const post = await t.textPost.create({ data: { organizationId: org.id, siteId: site.id, title: "Reset me", slug: "reset-me", status: "published" } });
    const other = await t.textPost.create({ data: { organizationId: org.id, siteId: site.id, title: "Keep me", slug: "keep-me", status: "published" } });
    const link = await t.textLink.create({ data: { organizationId: org.id, siteId: site.id, postId: post.id, url: "https://example.com/a", label: "A" } });
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const base = { organizationId: org.id, siteId: site.id };
    // Before the reset: two views (one with a utm tag) and a click on the post; one view on the other post.
    await t.textView.create({ data: { ...base, postId: post.id, visitorId: "a", params: { utm_source: "test" }, device: "desktop", createdAt: old } });
    await t.textView.create({ data: { ...base, postId: post.id, visitorId: "b", device: "desktop", createdAt: old } });
    await t.textLinkClick.create({ data: { ...base, postId: post.id, linkId: link.id, visitorId: "a", createdAt: old } });
    await t.textView.create({ data: { ...base, postId: other.id, visitorId: "c", createdAt: old } });
    // After it: one view.
    await t.textView.create({ data: { ...base, postId: post.id, visitorId: "d", device: "mobile" } });
    Object.assign(ids, { org: org.id, plan: plan.id, site: site.id, post: post.id, other: other.id, link: link.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("counts everything before a reset", async () => {
    const stats = await loadOnePostStats(ids.org, ids.post);
    expect(stats.views).toBe(3);
    expect(stats.clicks).toBe(1);
    expect((await loadSiteTotals(ids.org, ids.site)).views).toBe(4);
  });

  it("leaves out views and clicks from before the reset, on that post only, and undo brings them back", async () => {
    const t = tenantDb(ids.org);
    await t.textPost.updateMany({ where: { id: ids.post }, data: { statsResetAt: new Date(Date.now() - 60 * 60 * 1000) } });
    const stats = await loadOnePostStats(ids.org, ids.post);
    expect(stats.views).toBe(1);
    expect(stats.uniqueViews).toBe(1);
    expect(stats.clicks).toBe(0);
    expect(stats.links.every((link) => link.clicks === 0)).toBe(true);
    expect((await loadOnePostStats(ids.org, ids.other)).views).toBe(1);
    const totals = await loadSiteTotals(ids.org, ids.site);
    expect(totals.views).toBe(2);
    expect(totals.clicks).toBe(0);
    const traffic = await loadPostTraffic(ids.org, ids.post);
    const device = traffic.tables.find((table) => table.dimension === "device");
    expect(device?.rows.map((row) => [row.value, row.views])).toEqual([["mobile", 1]]);
    expect(traffic.tables.find((table) => table.dimension === "utm_source")).toBeUndefined();
    expect(await t.textView.count({ where: { postId: ids.post } })).toBe(3);

    await t.textPost.updateMany({ where: { id: ids.post }, data: { statsResetAt: null } });
    const back = await loadOnePostStats(ids.org, ids.post);
    expect(back.views).toBe(3);
    expect(back.clicks).toBe(1);
  });
});
