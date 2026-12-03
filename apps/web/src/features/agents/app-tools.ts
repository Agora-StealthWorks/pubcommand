import { brandProfile } from "@pubcommand/core";
import { loadAgentSubject, rawPrisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { visibleApps } from "@/lib/apps";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { pickBrand, scopeFor, type AgentContext } from "./context";
import { callAgentApi, describeForm, openPage, submitForm, type BridgeAgent } from "./page-bridge";
import { ToolError, requireEffect, UUID, str, type Tool } from "./tool-kit";
import { roleSlugIn } from "./view-as";
import { unknownEditorFields } from "../../../../../modules/funnels/editor-fields";
import { newBlockId } from "../../../../../modules/funnels/blocks";

/**
 * Using the apps: list_app_pages, open_page and submit_form let an agent work in any app the way a
 * person does (funnels, forms, calendar, testimonials, research, …), through the app's own pages
 * and server actions (features/agents/page-bridge.ts). Organization agents work in their own
 * organization with their own access. Platform agents name an organization and work there with the
 * access of their level (loadAgentSubject); submitting needs a level that allows changes.
 */

/** Changing tools: offered to every agent whose level allows changes (the gate in tools.ts); the app checks its access. */
export const canSubmit = (): boolean => true;

export async function bridgeAgent(ctx: AgentContext, args: Record<string, unknown>, submitting: boolean): Promise<BridgeAgent & { brands: { id: string; name: string; slug: string; niche: string | null }[] }> {
  const base = { userId: ctx.agent.userId, agentId: ctx.agent.id, tokenId: ctx.tokenId, homeOrganizationId: ctx.organization.id };
  if (ctx.scope === "platform") {
    if (submitting) requireEffect(ctx, "write");
    const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
    if (!wanted) throw new ToolError("organization is required (slug or id).");
    const org = await rawPrisma().organization.findFirst({ where: { deletedAt: null, suspendedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] }, select: { id: true, slug: true } });
    if (!org) throw new ToolError(`No active organization "${wanted}". Call list_organizations.`);
    const brands = await tenantDb(org.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, niche: true } });
    const b = str(args, "brand", 100)?.trim().toLowerCase();
    const brand = b ? brands.find((x) => x.id === b || x.slug === b || x.name.toLowerCase() === b) : brands[0];
    if (b && !brand) throw new ToolError(`No brand "${b}" there. Brands: ${brands.map((x) => x.name).join(", ")}.`);
    return { ...base, organizationId: org.id, organizationSlug: org.slug, brandId: brand?.id ?? null, level: ctx.level, effects: ctx.effects, anyBrand: true, brands };
  }
  if (args.organization) throw new ToolError("organization is only for platform agents. You work in your own organization.");
  const brand = args.brand ? pickBrand(ctx, args.brand) : (ctx.brands[0] ?? null);
  if (args.brand && !brand) throw new ToolError("No brand by that name you can work in. Call list_brands.");
  const brands = await tenantDb(ctx.organization.id).brand.findMany({ where: { id: { in: ctx.brands.map((x) => x.id) } }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, niche: true } });
  return { ...base, organizationId: ctx.organization.id, organizationSlug: ctx.organization.slug, brandId: brand?.id ?? null, level: ctx.level, effects: ctx.effects, anyBrand: false, brands };
}


/** The funnel's own brand (an organization agent must have access to it). */
async function funnelAgent(ctx: AgentContext, args: Record<string, unknown>, submitting: boolean): Promise<{ agent: BridgeAgent; funnelId: string }> {
  const agent = await bridgeAgent(ctx, { ...args, brand: undefined }, submitting);
  const funnelId = (str(args, "funnel", 40) ?? "").trim().toLowerCase();
  if (!UUID.test(funnelId)) throw new ToolError("funnel must be the funnel's id (from /funnels or its page address).");
  const row = await tenantDb(agent.organizationId).funnel.findFirst({ where: { id: funnelId, deletedAt: null }, select: { brandId: true } });
  if (!row || (!agent.anyBrand && !ctx.brands.some((b) => b.id === row.brandId))) throw new ToolError("No funnel with that id you can work on.");
  return { agent: { ...agent, brandId: row.brandId }, funnelId };
}

const PARTS = ["design", "home", "offer"] as const;

const where = {
  organization: { type: "string", description: "Platform agents only: the organization (slug or id)." },
  brand: { type: "string", description: "Brand id, slug or name to work in (default: the first)." },
};

export const APP_TOOLS: Tool[] = [
  {
    name: "list_app_pages",
    title: "List the apps",
    description: "The apps you can use in the organization (funnels, forms, calendar, websites, research…) and their pages. Open one with open_page.",
    inputSchema: { type: "object", properties: { ...where }, additionalProperties: false },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const agent = await bridgeAgent(ctx, args, false);
      const subject =
        ctx.scope === "platform"
          ? await loadAgentSubject(agent.organizationId, { userId: ctx.agent.userId, scope: "platform", level: ctx.level, customAccess: ctx.customAccess }, moduleRegistry.permissionModules())
          : ctx.subject;
      if (!subject) throw new ToolError("That organization is not available.");
      const brand = agent.brands.find((b) => b.id === agent.brandId) ?? null;
      const scope = ctx.scope === "platform" ? { organizationId: agent.organizationId, brandId: agent.brandId } : scopeFor(ctx, agent.brandId);
      const apps = visibleApps(subject, scope, brandProfile({ name: brand?.name ?? "", niche: brand?.niche }).niche);
      return {
        data: {
          brand: brand?.name ?? null,
          apps: apps.map((app) => ({ app: app.name, page: app.href, pages: app.subnav.map((item) => ({ name: item.label, page: item.href })) })),
          also: [{ name: "Settings (brands, users, publications)", page: "/settings" }],
          how: "open_page shows a page's text, links and forms; submit_form fills in and sends one of its forms, exactly as a person would.",
        },
      };
    },
  },
  {
    name: "open_page",
    title: "Open an app page",
    description:
      "Open any page of PubCommand's apps as you (e.g. /funnels, /forms, /calendar, /funnels/<id>): returns the page's text, its links (other pages to open), and every form on it with its fields (names, labels, current values, choices) and buttons. Then use submit_form to act.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "The page, starting with /, e.g. /funnels." },
        ...where,
        as_role: { type: "string", description: "Platform agents only: see the page as a member with this role would (a role slug such as user, editor or admin; read-only, never more than your own access)." },
      },
      required: ["path"],
      additionalProperties: false,
    },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const asRole = args.as_role !== undefined && args.as_role !== null && args.as_role !== "";
      if (asRole && ctx.scope !== "platform") throw new ToolError("as_role is only for platform agents.");
      const agent = await bridgeAgent(ctx, args, false);
      if (asRole) {
        agent.role = await roleSlugIn(agent.organizationId, args.as_role);
        agent.viewOnly = true;
      }
      const page = await openPage(agent, str(args, "path", 500) ?? "");
      return {
        data: { path: page.path, title: page.title, ...(page.message.notice || page.message.error ? { message: page.message } : {}), text: page.text, links: page.links, forms: page.forms.map(describeForm) },
        targetType: "page",
        targetId: page.path.slice(0, 200),
      };
    },
  },
  {
    name: "submit_form",
    title: "Submit a form on a page",
    description:
      'Fill in and send a form on a page, as a person would (it runs the app\'s own action, with your permissions). Name the form by its index or title/button from open_page; give only the fields to change (others keep their current values; fields a page fills in with JavaScript, such as an editor\'s hidden bodyHtml or an intent like publish, can be sent too); checkboxes take true/false; choose a button by label when a form has several (e.g. "Publish"). files sets file fields from public https image addresses or the file itself as data:image/png;base64,… Returns the app\'s message (e.g. "Saved.") and the page you land on.',
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "The page the form is on." },
        form: { description: "Form index (number) or its title / button label (text).", anyOf: [{ type: "integer" }, { type: "string" }] },
        fields: { type: "object", description: "Field name → value." },
        button: { type: "string", description: "Which button to press, by label." },
        files: { type: "object", description: "File field name → a public https image address, or the file itself as data:image/png;base64,… (PNG, JPG, GIF or WebP)." },
        ...where,
      },
      required: ["path", "form"],
      additionalProperties: false,
    },
    effect: "write",
    available: canSubmit,
    run: async (ctx, args) => {
      const agent = await bridgeAgent(ctx, args, true);
      const form = typeof args.form === "number" ? args.form : typeof args.form === "string" ? args.form : 0;
      const fields = args.fields && typeof args.fields === "object" && !Array.isArray(args.fields) ? (args.fields as Record<string, unknown>) : {};
      const files = args.files && typeof args.files === "object" && !Array.isArray(args.files) ? Object.fromEntries(Object.entries(args.files as Record<string, unknown>).map(([k, v]) => [k, String(v)])) : undefined;
      const result = await submitForm(agent, str(args, "path", 500) ?? "", { form, fields, button: str(args, "button", 100), files });
      if (result.result === "error") throw new ToolError(`The app said: ${result.message}`);
      // A destructive form (admins only) is logged as such in the agent's activity.
      return { data: result, targetType: result.effect === "delete" ? "page_delete" : "page", targetId: result.now_at.slice(0, 200) };
    },
  },
  {
    name: "get_funnel_editor",
    title: "Read a funnel's Design, Home page and Offer section",
    description:
      "The funnel builder's Design tab (header, page, content box, tiles, footer, fonts, logo, legal links, Forms theme), Home page blocks and Offer section blocks as JSON, plus the choices they can use (forms, SMS forms, module and page targets, themes, fonts: the keys design.page.font and design.page.headingFont accept, with their names, headingFont null = same as body; design_options and block_options: the allowed values of every option field) and every block type with its fields. Also returns preview_links: signed links that show the draft without signing in (open them in a browser to check or screenshot your work). Change what you need and send it back with save_funnel_editor.",
    inputSchema: { type: "object", properties: { funnel: { type: "string", description: "The funnel id." }, organization: where.organization }, required: ["funnel"], additionalProperties: false },
    effect: "read",
    available: () => true,
    run: async (ctx, args) => {
      const { agent, funnelId } = await funnelAgent(ctx, args, false);
      return { data: await callAgentApi(agent, `/agent-api/funnels/${funnelId}`), targetType: "funnel", targetId: funnelId };
    },
  },
  {
    name: "save_funnel_editor",
    title: "Save a funnel's Design, Home page or Offer section",
    description:
      'Save one part of the funnel builder, exactly as its Save button does. part "design": data is the design object from get_funnel_editor (design, logoAssetId, logoUrl, companyName, privacyUrl, termsUrl, footerHtml, formThemeId). Fields left out keep their values, inside design too: { design: { page: { font: "inter" } } } changes only the font. part "offer": data is { blocks }. part "home": data is { blocks, shell, title }. Blocks replace the whole list: send every block, in order, each with a type and its fields (new blocks need no id). Images: add them with add_funnel_image and use the id and src it returns. It goes live on the funnel\'s pages at once.',
    inputSchema: {
      type: "object",
      properties: { funnel: { type: "string", description: "The funnel id." }, part: { type: "string", enum: [...PARTS] }, data: { type: "object" }, organization: where.organization },
      required: ["funnel", "part", "data"],
      additionalProperties: false,
    },
    effect: "write",
    available: canSubmit,
    run: async (ctx, args) => {
      const { agent, funnelId } = await funnelAgent(ctx, args, true);
      const part = String(args.part ?? "");
      if (!(PARTS as readonly string[]).includes(part)) throw new ToolError('part must be "design", "home" or "offer".');
      const data = args.data && typeof args.data === "object" && !Array.isArray(args.data) ? (args.data as Record<string, unknown>) : {};
      if (part !== "design" && Array.isArray(data.blocks)) data.blocks = data.blocks.map((block: unknown) => (block && typeof block === "object" && !(block as { id?: unknown }).id ? { ...block, id: newBlockId() } : block));
      const unknown = unknownEditorFields(part, data);
      await callAgentApi(agent, `/agent-api/funnels/${funnelId}`, "PUT", { part, data });
      const now = await callAgentApi(agent, `/agent-api/funnels/${funnelId}`);
      return {
        data: {
          saved: part,
          ...(unknown.length ? { warning: `Not saved (not fields of the ${part} editor, so ignored): ${unknown.slice(0, 40).join(", ")}${unknown.length > 40 ? ` and ${unknown.length - 40} more` : ""}. Check the names against get_funnel_editor (blocks[].fields, design_options).` } : {}),
          now: now[part],
        },
        targetType: "funnel",
        targetId: funnelId,
      };
    },
  },
  {
    name: "add_funnel_image",
    title: "Add an image to a funnel",
    description:
      'Upload an image to the funnel: either from a public https address (image_url) or the file itself (image_base64, the bytes base64-encoded, plus a filename; PNG, JPG, GIF or WebP, up to 3 MB; SVG is refused). kind: the funnel logo ("logo"), header or page background ("header_bg", "page_bg"), footer logo ("footer_logo"), or anything placed in blocks ("block", the default): image blocks, logo strip logos, package images and testimonial photos. Returns the id and src to put in save_funnel_editor: logoAssetId; an image block\'s assetId; a logo strip item\'s assetId; a pricing tier\'s imageAssetId; a testimonial\'s photoAssetId.',
    inputSchema: {
      type: "object",
      properties: {
        funnel: { type: "string", description: "The funnel id." },
        image_url: { type: "string", description: "A public https address of the image." },
        image_base64: { type: "string", description: "The image file, base64-encoded (instead of image_url)." },
        filename: { type: "string", description: "The file name, e.g. logo.png (with image_base64)." },
        kind: { type: "string", enum: ["logo", "header_bg", "page_bg", "footer_logo", "block"] },
        organization: where.organization,
      },
      required: ["funnel"],
      additionalProperties: false,
    },
    effect: "write",
    available: canSubmit,
    run: async (ctx, args) => {
      const { agent, funnelId } = await funnelAgent(ctx, args, true);
      const imageUrl = (str(args, "image_url", 8_000_000) ?? "").trim();
      // A data: URL in image_url is the file itself, not an address.
      const inline = /^data:image\/[a-z0-9.+-]+;base64,/i.test(imageUrl) ? imageUrl : typeof args.image_base64 === "string" ? args.image_base64 : "";
      const base64 = inline.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
      if (!base64 && !imageUrl) throw new ToolError("Give image_url (a public https address) or image_base64 (the file's bytes, base64-encoded).");
      if (!base64 && !/^https:\/\//i.test(imageUrl)) throw new ToolError("image_url must be a public https:// address. To send a file from your computer, put its bytes base64-encoded in image_base64 (with a filename) instead.");
      if (base64.length > 4_200_000) throw new ToolError("Images must be under 3 MB.");
      const result = await callAgentApi(agent, `/agent-api/funnels/${funnelId}`, "POST", base64 ? { image_base64: base64, filename: str(args, "filename", 200) ?? "image", kind: str(args, "kind", 20) ?? "block" } : { image_url: imageUrl.slice(0, 2000), kind: str(args, "kind", 20) ?? "block" });
      return { data: { id: result.id, src: result.src }, targetType: "funnel_asset", targetId: String(result.id ?? "") };
    },
  },
];
