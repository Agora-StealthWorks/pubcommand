import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";

/**
 * App-wide ChartBuilder templates (Console → ChartBuilder templates): every organization gets a linked copy, a starter
 * seeded before app-wide templates existed becomes that copy unless the organization edited it (then it is kept as the
 * organization's own predefined template), a console change rewrites every copy, and a hidden copy stays hidden.
 * Creates its own organizations and its own app-wide template (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
vi.mock("next/server", () => ({ after: () => undefined }));

const { ensureStarterTemplates, listTemplates, recheckStarterTemplates } = await import("./server");
const { listPlatformTemplates, SHARED_STARTERS, syncCopies } = await import("./platform-templates");
const { normalizeStyle } = await import("../../../../../modules/charts/spec");

const sfx = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", fresh: "", legacy: "", hidden: "", platform: "", removed: "" };
const [untouched, edited, deletedStarter] = SHARED_STARTERS;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `pt-${sfx}`, name: "Platform templates test", seatLimit: 5, monthlyPriceCents: 0 } });
  const fresh = await db.organization.create({ data: { name: `PT Fresh ${sfx}`, slug: `pt-fresh-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const legacy = await db.organization.create({ data: { name: `PT Legacy ${sfx}`, slug: `pt-legacy-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const hidden = await db.organization.create({ data: { name: `PT Hidden ${sfx}`, slug: `pt-hidden-${sfx}`, planId: plan.id, seatLimit: 5 } });
  Object.assign(ids, { plan: plan.id, fresh: fresh.id, legacy: legacy.id, hidden: hidden.id });
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: [ids.fresh, ids.legacy, ids.hidden] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
  if (ids.platform) await platformTx((tx) => tx.chartPlatformTemplate.deleteMany({ where: { id: ids.platform } }));
  // The removed starter is put back as it was (CI shares this table between test files).
  if (ids.removed) await platformTx((tx) => tx.chartPlatformTemplate.updateMany({ where: { id: ids.removed }, data: { deletedAt: null } }));
});

describe("app-wide ChartBuilder templates", () => {
  it("seeds the shared code starters as app-wide templates", async () => {
    const slugs = new Set((await listPlatformTemplates({ includeDeleted: true })).map((t) => t.slug));
    for (const starter of SHARED_STARTERS) expect(slugs.has(starter.slug)).toBe(true);
  });

  it("gives a new organization a linked copy of every app-wide template", async () => {
    const platform = await listPlatformTemplates();
    const templates = await listTemplates(ids.fresh);
    const copies = templates.filter((t) => t.kind === "app");
    expect(copies.map((t) => t.name).sort()).toEqual(platform.map((t) => t.name).sort());
    expect(copies.every((t) => t.locked)).toBe(true);
  });

  it("links an untouched starter and keeps an edited one as the organization's own", async () => {
    if (!untouched || !edited) throw new Error("needs two shared starters");
    const org = tenantDb(ids.legacy);
    const before = await org.chartTemplate.create({
      data: { organizationId: ids.legacy, slug: untouched.slug, name: untouched.name, category: untouched.category, style: untouched.style as unknown as Prisma.InputJsonValue, locked: true },
    });
    const changed = normalizeStyle({ ...edited.style, subtitle: `Our own ${sfx}` });
    const mine = await org.chartTemplate.create({
      data: { organizationId: ids.legacy, slug: edited.slug, name: edited.name, category: edited.category, style: changed as unknown as Prisma.InputJsonValue, locked: true },
    });
    await org.auditLog.create({ data: { organizationId: ids.legacy, action: "chart.template.updated", targetType: "chart_template", targetId: mine.id } });

    recheckStarterTemplates();
    await ensureStarterTemplates(ids.legacy);

    const linked = await org.chartTemplate.findFirst({ where: { id: before.id } });
    expect(linked?.platformTemplateId).toBeTruthy();
    const kept = await org.chartTemplate.findFirst({ where: { id: mine.id } });
    expect(kept?.platformTemplateId).toBeNull();
    expect(kept?.slug).toBeNull();
    expect(kept?.name).toBe(`${edited.name} (team version)`);
    expect(normalizeStyle(kept?.style).subtitle).toBe(`Our own ${sfx}`);
    // A fresh copy of the app-wide one sits next to the team's version.
    const copies = await org.chartTemplate.findMany({ where: { platformTemplateId: { not: null }, name: edited.name } });
    expect(copies).toHaveLength(1);
    const kinds = new Map((await listTemplates(ids.legacy)).map((t) => [t.id, t.kind]));
    expect(kinds.get(mine.id)).toBe("org");
    expect(kinds.get(before.id)).toBe("app");
  });

  it("rewrites every organization's copy when the console changes a template, and keeps a hidden copy hidden", async () => {
    const style = normalizeStyle({ ...(untouched?.style ?? {}), subtitle: "Console v1" });
    const created = await platformTx((tx) =>
      tx.chartPlatformTemplate.create({ data: { name: `Console ${sfx}`, category: "PROMO", style: style as unknown as Prisma.InputJsonValue, sortOrder: 9000 } }),
    );
    ids.platform = created.id;
    recheckStarterTemplates();
    await ensureStarterTemplates(ids.fresh);
    await ensureStarterTemplates(ids.legacy);
    const copyIn = (org: string) => tenantDb(org).chartTemplate.findFirst({ where: { platformTemplateId: created.id } });
    expect(await copyIn(ids.fresh)).toBeTruthy();
    expect(await copyIn(ids.legacy)).toBeTruthy();

    // The legacy organization hides it.
    await tenantDb(ids.legacy).chartTemplate.updateMany({ where: { platformTemplateId: created.id }, data: { deletedAt: new Date() } });

    const next = { id: created.id, name: `Console ${sfx} v2`, description: "", category: "PUBLICATION", sortOrder: 9000, style: normalizeStyle({ ...style, subtitle: "Console v2" }) };
    const changed = await platformTx(async (tx) => {
      await tx.chartPlatformTemplate.update({ where: { id: created.id }, data: { name: next.name, category: next.category, style: next.style as unknown as Prisma.InputJsonValue } });
      return syncCopies(tx, next);
    });
    expect(changed).toBe(2);
    const fresh = await copyIn(ids.fresh);
    expect(fresh?.name).toBe(next.name);
    expect(fresh?.category).toBe("PUBLICATION");
    expect(normalizeStyle(fresh?.style).subtitle).toBe("Console v2");

    recheckStarterTemplates();
    await ensureStarterTemplates(ids.legacy);
    const hidden = await copyIn(ids.legacy);
    expect(hidden?.deletedAt).not.toBeNull();
    expect((await listTemplates(ids.legacy)).some((t) => t.name === next.name)).toBe(false);
  });

  it("keeps hidden what the organization deleted or the console removed", async () => {
    if (!untouched || !deletedStarter) throw new Error("needs three shared starters");
    const org = tenantDb(ids.hidden);
    // An edited starter the organization deleted: it stays deleted (no fresh visible copy).
    const gone = await org.chartTemplate.create({
      data: {
        organizationId: ids.hidden,
        slug: deletedStarter.slug,
        name: deletedStarter.name,
        category: deletedStarter.category,
        style: normalizeStyle({ ...deletedStarter.style, subtitle: `Edited ${sfx}` }) as unknown as Prisma.InputJsonValue,
        locked: true,
        deletedAt: new Date(),
      },
    });
    await org.auditLog.create({ data: { organizationId: ids.hidden, action: "chart.template.updated", targetType: "chart_template", targetId: gone.id } });
    // An untouched starter whose app-wide template the console removed before this organization was checked.
    const old = await org.chartTemplate.create({
      data: { organizationId: ids.hidden, slug: untouched.slug, name: untouched.name, category: untouched.category, style: untouched.style as unknown as Prisma.InputJsonValue, locked: true },
    });
    const removed = (await listPlatformTemplates()).find((t) => t.slug === untouched.slug);
    if (!removed) throw new Error("starter not seeded");
    ids.removed = removed.id;
    await platformTx((tx) => tx.chartPlatformTemplate.update({ where: { id: removed.id }, data: { deletedAt: new Date() } }));

    recheckStarterTemplates();
    const visible = (await listTemplates(ids.hidden)).map((t) => t.name);
    expect(visible).not.toContain(deletedStarter.name);
    expect(visible).not.toContain(untouched.name);
    expect((await org.chartTemplate.findFirst({ where: { id: old.id } }))?.deletedAt).not.toBeNull();
    expect(await org.chartTemplate.count({ where: { slug: deletedStarter.slug, deletedAt: null } })).toBe(0);
  });
});
