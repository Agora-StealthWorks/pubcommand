import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { ToolError, type Tool } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * Platform agents' console tools against the local database: menus and app images (menu_get,
 * menu_set_order, app_image_set, app_card_update), organization and brand logos, and publishing a
 * new Platform Support tutorial. Changes need "Can make admin changes" and a reason, and are audited.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "test-auth-secret-of-enough-length";

const { CONSOLE_TOOLS } = await import("./console-tools");
const { SUPPORT_TOOLS } = await import("./support-tools");
const { loadAppCardSettings, loadMenuLayout, saveAppCard, saveMenuLayout } = await import("../app-cards/store");
const { syncPlatformSupport } = await import("../platform-support/sync");
const { repoRoot } = await import("../usage/reference");

const S = randomBytes(4).toString("hex");
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const ids = { org: "", plan: "", brand: "", agentUser: randomUUID() };
const db = rawPrisma();

const ctx = (allowAdminActions: boolean) =>
  ({ scope: "platform", allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], subject: { entitledModuleIds: [] }, brands: [], agent: { id: `agent-${S}`, name: "Console agent", platform: "claude", userId: ids.agentUser, ownerUserId: ids.agentUser } }) as unknown as AgentContext;
const tool = (name: string): Tool => [...CONSOLE_TOOLS, ...SUPPORT_TOOLS].find((t) => t.name === name)!;
const audits = (action: string) => db.platformAuditLog.findMany({ where: { actorId: ids.agentUser, action } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `ct-${S}`, name: "Console tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `Logo Org ${S}`, slug: `ct-${S}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: `Logo Brand ${S}`, slug: `ctb-${S}`, niche: "finance" } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
});

afterAll(async () => {
  await platformTx((tx) => tx.platformSupportArticle.deleteMany({ where: { slug: `agent-guide-${S}` } }));
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("console tools need admin changes", () => {
  it("are offered only to platform agents with admin changes (reads to every platform agent) and refuse otherwise", async () => {
    for (const name of ["menu_set_order", "app_image_set", "app_card_update", "organization_logo_set", "support_tutorial_create"]) {
      expect(toolOffered(ctx(false), tool(name))).toBe(false);
      expect(toolOffered(ctx(true), tool(name))).toBe(true);
    }
    expect(toolOffered(ctx(false), tool("menu_get"))).toBe(true);
    expect(toolOffered(ctx(false), tool("organization_branding_get"))).toBe(true);
    await expect(tool("menu_set_order").run(ctx(false), { menu: "app_cards", app_ids: ["forms"], reason: "Testing refusal" })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("support_tutorial_create").run(ctx(false), { slug: `x-${S}`, title: "x", summary: "x", text: "x".repeat(30) })).rejects.toBeInstanceOf(ToolError);
    // A reason is required.
    await expect(tool("app_card_update").run(ctx(true), { app: "forms", on_dashboard: true })).rejects.toThrow(/reason/);
  });
});

describe("menus and app images", () => {
  it("reorders the organization sidebar, sets and removes an app's card image and icon, and audits each change", async () => {
    const layoutBefore = await loadMenuLayout();
    const cardBefore = (await loadAppCardSettings()).forms;
    try {
      const snapshot = (await tool("menu_get").run(ctx(false), {})).data as { organization_sidebar: { sections: { id: string; apps: string[] }[] }; app_cards: { id: string }[] };
      expect(snapshot.app_cards.some((card) => card.id === "forms")).toBe(true);
      const sections = [...snapshot.organization_sidebar.sections].reverse();
      await tool("menu_set_order").run(ctx(true), { menu: "organization_sidebar", sections, reason: `Test reorder ${S}` });
      expect((await loadMenuLayout())?.sections[0]?.id).toBe(sections[0]!.id);
      const [row] = await audits("sidebar_menu.reordered");
      expect(row?.metadata).toMatchObject({ reason: `Test reorder ${S}`, agentId: `agent-${S}` });

      await tool("app_image_set").run(ctx(true), { app: "forms", slot: "card", image: PNG, reason: "New card art" });
      expect((await loadAppCardSettings()).forms?.imageVersion).toBeTruthy();
      await tool("app_image_set").run(ctx(true), { app: "nav-dashboard", slot: "icon_dark", image: PNG, reason: "Dark icon" });
      expect((await loadAppCardSettings())["nav-dashboard"]?.iconDarkVersion).toBeTruthy();
      await tool("app_image_set").run(ctx(true), { app: "nav-dashboard", slot: "icon_dark", remove: true, reason: "Undo dark icon" });
      expect((await loadAppCardSettings())["nav-dashboard"]?.iconDarkVersion).toBeFalsy();
      await expect(tool("app_image_set").run(ctx(true), { app: "nope", slot: "card", image: PNG, reason: "Unknown app" })).rejects.toThrow(/menu_get/);
      expect((await audits("app_card.image_uploaded")).length).toBe(1);
      expect((await audits("app_card.icon_removed")).length).toBe(1);
    } finally {
      await saveMenuLayout({ layout: layoutBefore, actorId: ids.agentUser });
      if (!cardBefore?.imageVersion) await saveAppCard({ moduleId: "forms", actorId: ids.agentUser, data: { imageMime: null, imageData: null } });
    }
  });
});

describe("organization and brand logos", () => {
  it("sets an organization's logo and a brand's logo, keeping the color unless one is sent", async () => {
    await tool("organization_logo_set").run(ctx(true), { organization: `ct-${S}`, image: PNG, slot: "light", color: "#1F2A44", reason: "Logo from the brand kit" });
    const own = await tenantDb(ids.org).organizationBranding.findFirst({ select: { logoMime: true, primaryColor: true } });
    expect(own).toMatchObject({ logoMime: "image/png", primaryColor: "#1f2a44" });
    await tool("organization_logo_set").run(ctx(true), { organization: ids.org, remove: "light", reason: "Remove the old logo" });
    expect(await tenantDb(ids.org).organizationBranding.findFirst({ select: { logoMime: true, primaryColor: true } })).toMatchObject({ logoMime: null, primaryColor: "#1f2a44" });

    await tool("organization_logo_set").run(ctx(true), { organization: `ct-${S}`, brand: `ctb-${S}`, image: PNG, slot: "dark", reason: "Brand logo" });
    const brand = await tenantDb(ids.org).pubBrandBranding.findFirst({ where: { brandId: ids.brand }, select: { logoOnDarkMime: true } });
    expect(brand?.logoOnDarkMime).toBe("image/png");
    const read = (await tool("organization_branding_get").run(ctx(false), { organization: `ct-${S}` })).data as { organization: { primary_color: string }; brands: { id: string; logo_dark_background: boolean }[] };
    expect(read.organization.primary_color).toBe("#1f2a44");
    expect(read.brands.find((b) => b.id === ids.brand)?.logo_dark_background).toBe(true);
    await expect(tool("organization_logo_set").run(ctx(true), { organization: `ct-${S}`, color: "blue", reason: "Bad color" })).rejects.toBeInstanceOf(ToolError);
    expect((await audits("organization.branding")).length).toBe(2);
    expect((await audits("organization.brand.branding")).length).toBe(1);
  });
});

describe("support_tutorial_create", () => {
  it("publishes a new tutorial that reads back, survives the repository sync, refuses a taken slug, and comes back after a take-down", async () => {
    const slug = `agent-guide-${S}`;
    const text = "1. Open **Forms**.\n2. Click **New form**.\n3. Click **Publish**.";
    const created = await tool("support_tutorial_create").run(ctx(true), { slug, title: `Making a form ${S}`, summary: "How to make a form.", text, app: "forms", section: "Apps" });
    expect(created.targetType).toBe("platform_support_article");
    const read = (await tool("support_tutorial_get").run(ctx(false), { slug })).data as { title: string; text: string; audience: string };
    expect(read).toMatchObject({ title: `Making a form ${S}`, text, audience: "platform-wide" });
    const [audit] = await audits("platform_support.article.created");
    expect(audit).toMatchObject({ targetType: "platform_support_article", targetId: created.targetId });

    await expect(tool("support_tutorial_create").run(ctx(true), { slug, title: "Again", summary: "Again.", text })).rejects.toThrow(/already exists/);
    await expect(tool("support_tutorial_create").run(ctx(true), { slug: "Bad Slug", title: "x", summary: "x", text })).rejects.toThrow(/slug/);

    await syncPlatformSupport(repoRoot(new URL(".", import.meta.url).pathname));
    const row = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug } }));
    expect(row.archivedAt).toBeNull();

    await tool("support_tutorial_update").run(ctx(true), { slug, summary: "How to make and publish a form." });
    await tool("support_tutorial_retire").run(ctx(true), { slug });
    await tool("support_tutorial_retire").run(ctx(true), { slug, restore: true });
    const restored = (await tool("support_tutorial_get").run(ctx(false), { slug })).data as { summary: string };
    expect(restored.summary).toBe("How to make and publish a form.");
  });
});
