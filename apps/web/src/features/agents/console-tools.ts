import { tenantDb } from "@pubcommand/db";
import { applyAdminMenuOrder, applyCardOrder, applyOrgMenuOrder, cardApp, menuItem, menuSnapshot, resetAdminMenuOrderAs, resetOrgMenuOrder, setCardDetails, setCardImage, setNavIcon, type Via } from "../app-cards/menu-admin";
import { orgBrandingSummary } from "../org-branding/server";
import { saveBrandBrandingAsStaff, saveOrganizationBrandingAsStaff } from "../org-branding/staff";
import type { AgentContext } from "./context";
import { brand as findBrand, org as findOrg, reasonOf } from "./platform-org-tools";
import { imageFromInput } from "./remote-image";
import { ToolError, oneOf, str, type Tool } from "./tool-kit";

/**
 * Console settings for platform agents (features/agents/console-tools.ts):
 * - Menus and app artwork (Console → Apps → App settings and Menu & icons): the organization
 *   sidebar's order (one order for every organization), the console sidebar's order, the dashboard
 *   app cards' order, names and images, and each sidebar item's round icon (light and dark).
 * - Logos (Console → Organizations → an organization): the organization's own logo and its brands' logos.
 *
 * Every platform agent can read them; changes need "Can make admin changes" and a `reason`. Each
 * change goes through the console's own save functions (features/app-cards/menu-admin.ts,
 * features/org-branding/staff.ts), so validation and the platform audit rows are the same as a
 * super admin's, with the agent and the reason added to the audit metadata.
 */

const platform = (ctx: AgentContext) => ctx.scope === "platform";
const admin = (ctx: AgentContext) => ctx.scope === "platform" && ctx.allowAdminActions;

function adminOnly(ctx: AgentContext): void {
  if (!admin(ctx)) throw new ToolError('Only a platform agent with "Can make admin changes" can change console settings. A super admin turns it on in the console (AI Agents).');
}

function via(ctx: AgentContext, reason: string): Via {
  return { agentId: ctx.agent.id, agent: ctx.agent.name, reason };
}

function stringList(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new ToolError(`${key} must be a list of strings.`);
  return (value as string[]).slice(0, 200).map((item) => item.slice(0, 120));
}

const imageArg = {
  type: "string",
  description: "The image: a public https:// address (PubCommand downloads a copy) or the file itself as data:image/png;base64,…",
};

/** A Next.js redirect thrown by a console form helper (an upload problem), as a plain message. */
function redirectMessage(error: unknown): string | null {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT")) return null;
  const url = digest.split(";")[2] ?? "";
  const query = url.split("?")[1]?.split("#")[0] ?? "";
  return new URLSearchParams(query).get("error") ?? "That image could not be saved.";
}

async function withFormErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const message = redirectMessage(error);
    if (message) throw new ToolError(message);
    throw error;
  }
}

export const CONSOLE_TOOLS: Tool[] = [
  {
    name: "menu_get",
    title: "Menus and app images",
    description:
      "How the menus look today, as set in Console → Apps: the organization sidebar's sections and apps in order (one order for every organization), the console sidebar's entries and pages in order, the dashboard app cards (order, name, on the dashboard or not, image), and each sidebar item's round icon (light and dark, else its emoji). Use the ids here with menu_set_order, app_image_set and app_card_update.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
    available: platform,
    run: async () => ({ data: await menuSnapshot() }),
  },
  {
    name: "menu_set_order",
    title: "Reorder a menu",
    description:
      'Platform agents with "Can make admin changes": reorder a menu, like dragging it in Console → Apps → Menu & icons (or the app cards in App settings). menu=organization_sidebar: `sections` [{id, apps:[app ids]}] in order (section ids and app ids from menu_get; apps can move between sections; it applies to every organization). menu=console_sidebar: `order` (entry keys from menu_get) and `children` {group id: [page keys]} (pages stay in their group). menu=app_cards: `app_ids` in dashboard order (apps left out keep their order after them). Anything not mentioned keeps its place. reset=true goes back to the built-in order (not for app_cards). Needs a reason; audited.',
    inputSchema: {
      type: "object",
      properties: {
        menu: { type: "string", enum: ["organization_sidebar", "console_sidebar", "app_cards"] },
        sections: { type: "array", items: { type: "object", properties: { id: { type: "string" }, apps: { type: "array", items: { type: "string" } } }, required: ["id", "apps"] } },
        order: { type: "array", items: { type: "string" } },
        children: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
        app_ids: { type: "array", items: { type: "string" } },
        reset: { type: "boolean" },
        reason: { type: "string" },
      },
      required: ["menu", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      adminOnly(ctx);
      const reason = reasonOf(args);
      const menu = oneOf(args, "menu", ["organization_sidebar", "console_sidebar", "app_cards"] as const);
      const actorId = ctx.agent.userId;
      if (menu === "organization_sidebar") {
        if (args.reset === true) {
          await resetOrgMenuOrder({ actorId, via: via(ctx, reason) });
          return { data: { menu, reset: true, message: "The organization sidebar is back to the built-in order." }, targetType: "platform_setting", targetId: "sidebar_menu" };
        }
        if (!Array.isArray(args.sections) || !args.sections.length) throw new ToolError("sections is required: [{id, apps}] in order (see menu_get).");
        const sections = (args.sections as unknown[]).map((section, index) => {
          const raw = (section ?? {}) as { id?: unknown; apps?: unknown };
          if (typeof raw.id !== "string") throw new ToolError(`sections[${index}].id must be a section id from menu_get.`);
          return { id: raw.id, apps: stringList(raw.apps ?? [], `sections[${index}].apps`) };
        });
        const saved = await applyOrgMenuOrder({ sections, actorId, via: via(ctx, reason) });
        if (!saved.ok) throw new ToolError(saved.error);
        return { data: { menu, saved: saved.sections, message: "Saved. Every organization's sidebar uses this order now." }, targetType: "platform_setting", targetId: "sidebar_menu" };
      }
      if (menu === "console_sidebar") {
        if (args.reset === true) {
          await resetAdminMenuOrderAs({ actorId, via: via(ctx, reason) });
          return { data: { menu, reset: true, message: "The console sidebar is back to the built-in order." }, targetType: "platform_setting", targetId: "admin_menu" };
        }
        const order = stringList(args.order ?? [], "order");
        const children: Record<string, string[]> = {};
        if (args.children !== undefined) {
          if (!args.children || typeof args.children !== "object" || Array.isArray(args.children)) throw new ToolError("children must be an object: {group id: [page keys]}.");
          for (const [id, list] of Object.entries(args.children as Record<string, unknown>)) children[id] = stringList(list, `children.${id}`);
        }
        if (!order.length && !Object.keys(children).length) throw new ToolError("Send order and/or children (see menu_get).");
        const saved = await applyAdminMenuOrder({ order, children, actorId, via: via(ctx, reason) });
        if (!saved.ok) throw new ToolError(saved.error);
        return { data: { menu, saved: saved.layout, message: "Saved. Each staff member still sees only the pages they may open." }, targetType: "platform_setting", targetId: "admin_menu" };
      }
      if (args.reset === true) throw new ToolError("The app cards have no reset: send app_ids in the order you want.");
      const appIds = stringList(args.app_ids ?? [], "app_ids");
      if (!appIds.length) throw new ToolError("app_ids is required: app ids from menu_get, in dashboard order.");
      const saved = await applyCardOrder({ moduleIds: appIds, actorId, via: via(ctx, reason) });
      if (!saved.ok) throw new ToolError(saved.error);
      return { data: { menu, order: saved.order, message: "Saved. Dashboards show the app cards in this order." }, targetType: "app_card", targetId: "all" };
    },
  },
  {
    name: "app_image_set",
    title: "Set an app's image or icon",
    description:
      'Platform agents with "Can make admin changes": set or remove an app\'s artwork, like Console → Apps. slot=card: the app\'s dashboard card image (PNG, JPEG or WebP, up to 2 MB; remove goes back to the default artwork). slot=icon_light / icon_dark: the round sidebar icon for light or dark mode (square PNG, JPEG or WebP, up to 512 KB; without one the emoji is shown). `app` is an id from menu_get (apps, and for icons also nav-dashboard, nav-agents, nav-settings). Send `image` or remove=true. Needs a reason; audited.',
    inputSchema: {
      type: "object",
      properties: {
        app: { type: "string", description: "App or menu item id from menu_get." },
        slot: { type: "string", enum: ["card", "icon_light", "icon_dark"] },
        image: imageArg,
        remove: { type: "boolean" },
        reason: { type: "string" },
      },
      required: ["app", "slot", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      adminOnly(ctx);
      const reason = reasonOf(args);
      const moduleId = str(args, "app", 80)?.trim() ?? "";
      const slot = oneOf(args, "slot", ["card", "icon_light", "icon_dark"] as const)!;
      const known = slot === "card" ? cardApp(moduleId) : menuItem(moduleId);
      if (!known) throw new ToolError(`No ${slot === "card" ? "app" : "menu item"} "${moduleId}". Call menu_get.`);
      const remove = args.remove === true;
      const address = str(args, "image", 4_000_000)?.trim();
      if (!remove && !address) throw new ToolError("Send image (an https address or data:image/…;base64,…) or remove=true.");
      const bytes = remove ? null : (await imageFromInput(address!, slot === "card" ? 2 : 0.5, "image")).data;
      const saved =
        slot === "card"
          ? await setCardImage({ moduleId, bytes, actorId: ctx.agent.userId, via: via(ctx, reason) })
          : await setNavIcon({ moduleId, theme: slot === "icon_dark" ? "dark" : "light", bytes, actorId: ctx.agent.userId, via: via(ctx, reason) });
      if (!saved.ok) throw new ToolError(saved.error);
      const what = slot === "card" ? "card image" : `${slot === "icon_dark" ? "dark" : "light"} sidebar icon`;
      return { data: { app: moduleId, slot, removed: remove, message: remove ? `${known.name}'s ${what} removed.` : `${known.name}'s ${what} saved.` }, targetType: "app_card", targetId: moduleId };
    },
  },
  {
    name: "app_card_update",
    title: "Rename an app card or show/hide it",
    description:
      'Platform agents with "Can make admin changes": an app card\'s name on dashboards (an empty name goes back to the app\'s own name) and whether it shows on the dashboard of every organization that has the app, like Console → Apps → App settings. Needs a reason; audited.',
    inputSchema: {
      type: "object",
      properties: { app: { type: "string" }, name: { type: "string", maxLength: 60 }, on_dashboard: { type: "boolean" }, reason: { type: "string" } },
      required: ["app", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      adminOnly(ctx);
      const reason = reasonOf(args);
      const moduleId = str(args, "app", 80)?.trim() ?? "";
      if (!cardApp(moduleId)) throw new ToolError(`No app "${moduleId}". Call menu_get.`);
      const name = str(args, "name", 200);
      const onDashboard = typeof args.on_dashboard === "boolean" ? args.on_dashboard : undefined;
      if (name === undefined && onDashboard === undefined) throw new ToolError("Send name and/or on_dashboard.");
      const saved = await setCardDetails({ moduleId, name, onDashboard, actorId: ctx.agent.userId, via: via(ctx, reason) });
      if (!saved.ok) throw new ToolError(saved.error);
      return { data: { app: moduleId, message: "Saved." }, targetType: "app_card", targetId: moduleId };
    },
  },
  {
    name: "organization_branding_get",
    title: "An organization's logos",
    description:
      "An organization's own logo (for light and dark backgrounds) and main color, and each brand's logos and color, as set in Console → Organizations → the organization (or the organization's Settings). `organization` is a slug or id.",
    inputSchema: { type: "object", properties: { organization: { type: "string" } }, required: ["organization"], additionalProperties: false },
    readOnly: true,
    available: platform,
    run: async (_ctx, args) => {
      const target = await findOrg(args.organization);
      const db = tenantDb(target.id);
      const [own, brands, branding] = await Promise.all([
        orgBrandingSummary(target.id),
        db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
        db.pubBrandBranding.findMany({ select: { brandId: true, logoMime: true, logoOnDarkMime: true, primaryColor: true } }),
      ]);
      const byBrand = new Map(branding.map((row) => [row.brandId, row]));
      return {
        data: {
          organization: { id: target.id, name: target.name, slug: target.slug, logo_light_background: Boolean(own?.hasLight), logo_dark_background: Boolean(own?.hasDark), primary_color: own?.primaryColor ?? null },
          brands: brands.map((b) => {
            const row = byBrand.get(b.id);
            return { id: b.id, name: b.name, slug: b.slug, logo_light_background: Boolean(row?.logoMime), logo_dark_background: Boolean(row?.logoOnDarkMime), primary_color: row?.primaryColor ?? null };
          }),
        },
        targetType: "organization",
        targetId: target.id,
      };
    },
  },
  {
    name: "organization_logo_set",
    title: "Set an organization's or brand's logo",
    description:
      'Platform agents with "Can make admin changes": set an organization\'s own logo, or one of its brands\' logos (with `brand`), like Console → Organizations → the organization. slot=auto (default) files the logo by its artwork (dark artwork for light backgrounds, light artwork for dark ones); light / dark put it in that slot. PNG, JPG, GIF, WebP or SVG up to 2 MB. remove=light|dark|both removes logos; color sets the main color (#rrggbb, empty string clears it; left out keeps it). Needs a reason; audited.',
    inputSchema: {
      type: "object",
      properties: {
        organization: { type: "string", description: "Slug or id." },
        brand: { type: "string", description: "A brand's slug, name or id. Leave out for the organization's own logo." },
        image: imageArg,
        slot: { type: "string", enum: ["auto", "light", "dark"], description: "auto (default), or the background the logo is for." },
        remove: { type: "string", enum: ["light", "dark", "both"] },
        color: { type: "string", description: "Main color, #rrggbb." },
        reason: { type: "string" },
      },
      required: ["organization", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: admin,
    run: async (ctx, args) => {
      adminOnly(ctx);
      const reason = reasonOf(args);
      const target = await findOrg(args.organization);
      const brandRow = args.brand === undefined ? null : await findBrand(target.id, args.brand);
      const slot = oneOf(args, "slot", ["auto", "light", "dark"] as const, "auto")!;
      const remove = oneOf(args, "remove", ["light", "dark", "both"] as const);
      const address = str(args, "image", 4_000_000)?.trim();
      const color = str(args, "color", 20);
      if (!address && !remove && color === undefined) throw new ToolError("Send image, remove and/or color.");
      const form = new FormData();
      if (address) {
        const image = await imageFromInput(address, 2, "logo");
        form.set(slot === "auto" ? "logo" : slot === "light" ? "logoLight" : "logoDark", new File([image.data], image.filename, { type: image.mime }));
      }
      if (remove === "light" || remove === "both") form.set("remove-logoLight", "on");
      if (remove === "dark" || remove === "both") form.set("remove-logoDark", "on");
      const db = tenantDb(target.id);
      const currentColor = brandRow
        ? ((await db.pubBrandBranding.findFirst({ where: { brandId: brandRow.id }, select: { primaryColor: true } }))?.primaryColor ?? "")
        : ((await orgBrandingSummary(target.id))?.primaryColor ?? "");
      form.set("primaryColor", color ?? currentColor);
      const back = `/orgs/${target.id}`;
      if (brandRow) {
        const saved = await withFormErrors(() => saveBrandBrandingAsStaff({ organizationId: target.id, brandId: brandRow.id, formData: form, back, actorId: ctx.agent.userId, via: via(ctx, reason) }));
        if (!saved) throw new ToolError("Pick a color like #1f2a44.");
        return { data: { organization: target.name, brand: brandRow.name, ...saved, message: `${brandRow.name} branding saved.${saved.note ? ` ${saved.note}` : ""}` }, targetType: "brand", targetId: brandRow.id };
      }
      const saved = await withFormErrors(() => saveOrganizationBrandingAsStaff({ organizationId: target.id, formData: form, back, actorId: ctx.agent.userId, via: via(ctx, reason) }));
      return { data: { organization: target.name, ...saved, message: `${target.name} logo saved.${saved.note ? ` ${saved.note}` : ""}` }, targetType: "organization_branding", targetId: target.id };
    },
  },
];
