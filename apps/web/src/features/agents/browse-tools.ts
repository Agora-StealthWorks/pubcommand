import { DomUtils, parseDocument } from "htmlparser2";
import { rawPrisma } from "@pubcommand/db";
import { rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { resolveCustomHost } from "@/features/domains/resolve";
import { bridgeAgent } from "./app-tools";
import { browserAvailable, renderPage, type Viewport } from "./browser";
import type { AgentContext } from "./context";
import { bridgeBase, bridgeHeaders, checkViewPath, describeForm, getPage, readPage, siteOf, viewPathAllowed, type BridgeAgent } from "./page-bridge";
import { ToolError, oneOf, str, type Tool } from "./tool-kit";
import { roleSlugIn } from "./view-as";

/**
 * Browsing the whole platform, read-only, for platform agents (QA, support, checking work):
 * browse_page (a page's text and links), screenshot_page (a PNG from headless Chromium, plus
 * console errors and failed requests) and qa_page (a page check: status, errors, broken links,
 * missing alt text and labels). They open an organization's app pages (with full access, or
 * as_role: as a member with that role would see them), its public pages (/l/ funnels, /f/ forms,
 * /b/ mini-blogs, /w/ websites), the app host (support, what's new, downloads) and connected
 * custom domains. Never the admin console (it needs a staff browser session and its gate
 * cookie, which agents do not have), sign-in pages, people's accounts or token links.
 * Organization agents do not get these tools.
 */

const platform = (ctx: AgentContext) => ctx.scope === "platform";

function platformSite(sub: string | null): { host: string; proto: string } {
  const root = rootDomain();
  const local = root === "localhost" || !root.includes(".");
  const name = sub ? `${sub}.${root}` : root;
  return { host: local ? `${name}:${process.env.PORT ?? "3000"}` : name, proto: local ? "http" : "https" };
}

type Target = { agent: BridgeAgent; path: string; where: string };

/** Where to browse: an organization (+ path), the app host (site: "app"), or a full url. */
export async function browseTarget(ctx: AgentContext, args: Record<string, unknown>): Promise<Target> {
  if (!platform(ctx)) throw new ToolError("Browsing the platform is for platform agents.");
  const base = { userId: ctx.agent.userId, agentId: ctx.agent.id, tokenId: ctx.tokenId, homeOrganizationId: ctx.organization.id };
  const home: BridgeAgent = { ...base, organizationId: ctx.organization.id, organizationSlug: CONSOLE_ORG_SLUG, brandId: null, level: ctx.level, effects: ctx.effects, anyBrand: false, viewOnly: true };
  const rawUrl = str(args, "url", 2000)?.trim();
  const site = oneOf(args, "site", ["app", "marketing"] as const);
  let organization = str(args, "organization", 100)?.trim();
  let path = str(args, "path", 1000)?.trim() || "/";
  let fixed: { host: string; proto: string } | null = null;
  let customOrg: { id: string; slug: string } | null = null;
  let kind: "org" | "app" | "marketing" | "custom" = "org";

  if (rawUrl) {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new ToolError("url must be a full address, e.g. https://acme.pubcommand.com/l/launch.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new ToolError("url must start with https://");
    const host = url.hostname.toLowerCase();
    const root = rootDomain().toLowerCase();
    path = url.pathname + url.search;
    if (host === root || host === `www.${root}`) kind = "marketing";
    else if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -root.length - 1);
      if (sub === "app") kind = "app";
      else if (sub === "admin") throw new ToolError("The admin console cannot be browsed by agents: it needs a staff member's own browser session. Use the platform tools instead.");
      else if (sub.includes(".")) throw new ToolError(`No PubCommand site at ${host}.`);
      else organization = sub;
    } else {
      const custom = await resolveCustomHost(host);
      if (!custom) throw new ToolError(`${host} is not a PubCommand site or a connected custom domain.`);
      kind = "custom";
      customOrg = { id: custom.organizationId, slug: custom.orgSlug };
      fixed = { host, proto: "https" };
    }
  } else if (site) kind = site;

  const asRole = args.as_role === undefined || args.as_role === null || args.as_role === "" ? null : args.as_role;
  if (kind === "app" || kind === "marketing") {
    if (asRole) throw new ToolError("as_role works on organization pages only.");
    return { agent: { ...home, site: platformSite(kind === "app" ? "app" : null) }, path: checkViewPath(path), where: kind === "app" ? "app host" : "marketing site" };
  }
  if (kind === "custom" && customOrg) {
    const org = await rawPrisma().organization.findFirst({ where: { id: customOrg.id, deletedAt: null, suspendedAt: null }, select: { id: true, slug: true } });
    if (!org) throw new ToolError("That custom domain's organization is not active.");
    const agent: BridgeAgent = { ...base, organizationId: org.id, organizationSlug: org.slug, brandId: null, level: ctx.level, effects: ctx.effects, anyBrand: true, viewOnly: true, site: fixed! };
    if (asRole) agent.role = await roleSlugIn(org.id, asRole);
    return { agent, path: checkViewPath(path), where: `${fixed!.host} (custom domain of ${org.slug})` };
  }
  if (!organization) throw new ToolError("Name an organization (slug or id) with path, a full url, or site: \"app\".");
  const agent: BridgeAgent = { ...(await bridgeAgent(ctx, { organization, brand: args.brand }, false)), viewOnly: true };
  if (asRole) agent.role = await roleSlugIn(agent.organizationId, asRole);
  return { agent, path: checkViewPath(path), where: agent.role ? `${agent.organizationSlug} as role ${agent.role}` : `${agent.organizationSlug} (full access)` };
}

const browseArgs = {
  organization: { type: "string", description: "The organization (slug or id) whose pages to open: its app pages (/funnels, /forms, /settings…) and public pages (/l/<funnel>, /f/<form>, /b/<blog>, /w/<website>)." },
  path: { type: "string", description: "The page, starting with / (default /)." },
  site: { type: "string", enum: ["app", "marketing"], description: "Instead of an organization: app = the app host (/support, /whats-new, /downloads), marketing = the main site." },
  url: { type: "string", description: "Instead of organization/site + path: a full address on PubCommand or a connected custom domain." },
  brand: { type: "string", description: "Brand id, slug or name to view (default: the first)." },
  as_role: { type: "string", description: "See the page as a member with this role would (role slug such as user, editor or admin). Never more than your own access; read-only." },
};

const VIEWPORT = { type: "string", enum: ["desktop", "mobile"], description: "desktop (1366×900, default) or mobile (390×844)." };

/** Status of a page as the agent (one GET, redirects not followed). */
async function statusOf(agent: BridgeAgent, path: string): Promise<{ status: number; note?: string }> {
  const response = await fetch(`${bridgeBase()}${path}`, { headers: bridgeHeaders(agent), redirect: "manual", signal: AbortSignal.timeout(15_000) });
  void response.body?.cancel().catch(() => undefined);
  const location = response.headers.get("location");
  if (response.status >= 300 && response.status < 400 && location) {
    const next = new URL(location, `http://${siteOf(agent).host}`);
    return { status: response.status, note: /\/login$/.test(next.pathname) ? "sends to sign in" : `redirects to ${next.pathname}` };
  }
  return { status: response.status };
}

type Finding = { severity: "high" | "medium" | "low" | "info"; finding: string };

/** What a QA pass looks for in a page's HTML. */
export function htmlFindings(html: string): { findings: Finding[]; images: number; imagesWithoutAlt: string[]; fieldsWithoutLabel: string[]; h1: number } {
  const dom = parseDocument(html).children;
  const findings: Finding[] = [];
  const title = DomUtils.findOne((n) => n.name === "title", dom, true);
  if (!title || !DomUtils.textContent(title).trim()) findings.push({ severity: "medium", finding: "No <title>." });
  const h1 = DomUtils.findAll((n) => n.name === "h1", dom).length;
  if (h1 === 0) findings.push({ severity: "low", finding: "No <h1> heading." });
  if (h1 > 1) findings.push({ severity: "low", finding: `${h1} <h1> headings (one is best).` });
  const images = DomUtils.findAll((n) => n.name === "img", dom);
  const imagesWithoutAlt = images.filter((img) => img.attribs.alt === undefined).map((img) => (img.attribs.src ?? "").slice(0, 200));
  if (imagesWithoutAlt.length) findings.push({ severity: "low", finding: `${imagesWithoutAlt.length} of ${images.length} images have no alt text.` });
  const labelled = new Set(DomUtils.findAll((n) => n.name === "label" && Boolean(n.attribs.for), dom).map((l) => l.attribs.for));
  const fields = DomUtils.findAll((n) => (n.name === "input" || n.name === "select" || n.name === "textarea") && !["hidden", "submit", "button", "reset", "image"].includes((n.attribs.type ?? "").toLowerCase()), dom);
  const fieldsWithoutLabel = fields
    .filter((f) => {
      if (f.attribs["aria-label"] || f.attribs["aria-labelledby"] || f.attribs.title || (f.attribs.id && labelled.has(f.attribs.id))) return false;
      for (let p = f.parent as typeof f | null; p && p.type === "tag"; p = p.parent as typeof f | null) if (p.name === "label") return false;
      return true;
    })
    .map((f) => f.attribs.name ?? f.attribs.id ?? f.name);
  if (fieldsWithoutLabel.length) findings.push({ severity: "low", finding: `${fieldsWithoutLabel.length} form field(s) without a label: ${fieldsWithoutLabel.slice(0, 10).join(", ")}.` });
  return { findings, images: images.length, imagesWithoutAlt: imagesWithoutAlt.slice(0, 20), fieldsWithoutLabel: fieldsWithoutLabel.slice(0, 20), h1 };
}

export const BROWSE_TOOLS: Tool[] = [
  {
    name: "browse_page",
    title: "Browse any page (read-only)",
    description:
      "Open any page a user can reach, read-only: an organization's app pages (full access, or as_role to see exactly what a member with that role sees), its public pages (/l/ funnels, /f/ forms, /b/ mini-blogs, /w/ websites), the app host (site: \"app\": /support, /whats-new, /downloads) or a connected custom domain (url). Returns the page's status, text, links and forms (to read; nothing is sent). Not the admin console, sign-in pages, people's accounts or private token links.",
    inputSchema: { type: "object", properties: browseArgs, additionalProperties: false },
    effect: "read",
    available: platform,
    run: async (ctx, args) => {
      const target = await browseTarget(ctx, args);
      const page = await getPage(target.agent, target.path, checkViewPath);
      const view = readPage(page.path, page.status, page.html);
      return {
        data: { where: target.where, path: view.path, status: view.status, ms: page.ms, title: view.title, ...(view.message.notice || view.message.error ? { message: view.message } : {}), text: view.text, links: view.links, forms: view.forms.map(describeForm) },
        targetType: "page",
        targetId: `${siteOf(target.agent).host}${view.path}`.slice(0, 200),
      };
    },
  },
  {
    name: "screenshot_page",
    title: "Screenshot a page",
    description:
      "Render a page in a real browser (headless Chromium) as you, or as_role as a member with that role, and return a PNG screenshot plus the browser's console errors and failed requests. Same pages as browse_page. viewport desktop or mobile; full_page for the whole page (up to 8000 px tall). Read-only: the browser never sends a form or any change. One screenshot at a time, 30 seconds at most.",
    inputSchema: { type: "object", properties: { ...browseArgs, viewport: VIEWPORT, full_page: { type: "boolean", description: "Capture the whole page, not just the first screen." } }, additionalProperties: false },
    effect: "read",
    available: platform,
    run: async (ctx, args) => {
      const target = await browseTarget(ctx, args);
      const viewport = (oneOf(args, "viewport", ["desktop", "mobile"] as const) ?? "desktop") as Viewport;
      const fullPage = args.full_page === true;
      const result = await renderPage(target.agent, target.path, { viewport, fullPage, screenshot: true });
      const png = result.png!;
      return {
        data: {
          where: target.where,
          path: result.path,
          status: result.status,
          title: result.title,
          ms: result.ms,
          viewport,
          full_page: fullPage,
          ...(result.truncated ? { note: "The page is taller than 8000 px; the screenshot shows the top 8000 px." } : {}),
          console_errors: result.consoleErrors,
          failed_requests: result.failedRequests,
          ...(result.blocked.length ? { not_loaded_read_only: result.blocked } : {}),
          screenshot: { type: "image/png", bytes: png.length },
        },
        images: [{ data: png.toString("base64"), mimeType: "image/png" }],
        targetType: "page",
        targetId: `${siteOf(target.agent).host}${result.path}`.slice(0, 200),
      };
    },
  },
  {
    name: "qa_page",
    title: "QA a page",
    description:
      "Check a page as you, or as_role as a member with that role: status and load time, console errors and failed requests in a real browser, up to 20 of its links (broken, or sending that role to sign in), images without alt text, form fields without labels, title and headings. Same pages as browse_page. Read-only.",
    inputSchema: { type: "object", properties: { ...browseArgs, viewport: VIEWPORT }, additionalProperties: false },
    effect: "read",
    available: platform,
    run: async (ctx, args) => {
      const target = await browseTarget(ctx, args);
      const viewport = (oneOf(args, "viewport", ["desktop", "mobile"] as const) ?? "desktop") as Viewport;
      const page = await getPage(target.agent, target.path, checkViewPath);
      const view = readPage(page.path, page.status, page.html);
      const { findings, ...html } = htmlFindings(page.html);
      if (page.status >= 400) findings.unshift({ severity: "high", finding: `Returns HTTP ${page.status}.` });
      if (page.ms > 2500) findings.push({ severity: "medium", finding: `Slow: ${page.ms} ms to load.` });

      // Its own links, four at a time, skipping addresses agents never open.
      const links = view.links.map((link) => link.href).filter((href, i, all) => all.indexOf(href) === i);
      const queue = links.filter((href) => viewPathAllowed(new URL(href, "http://x").pathname)).slice(0, 20);
      const checked: { href: string; status: number; note?: string }[] = [];
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          for (let href = queue.shift(); href; href = queue.shift()) {
            try {
              checked.push({ href, ...(await statusOf(target.agent, href)) });
            } catch {
              checked.push({ href, status: 0, note: "did not answer" });
            }
          }
        }),
      );
      const broken = checked.filter((link) => link.status === 0 || link.status >= 400 || link.note === "sends to sign in");
      if (broken.length) findings.push({ severity: "medium", finding: `${broken.length} link(s) broken or not open to this ${target.agent.role ? "role" : "agent"}: ${broken.map((l) => `${l.href} (${l.note ?? l.status})`).slice(0, 10).join(", ")}.` });

      let browser: Record<string, unknown> = { skipped: "Chromium is not installed on this server (CHROMIUM_PATH)." };
      if (browserAvailable()) {
        try {
          const rendered = await renderPage(target.agent, target.path, { viewport, fullPage: false, screenshot: false });
          browser = { viewport, status: rendered.status, ms: rendered.ms, console_errors: rendered.consoleErrors, failed_requests: rendered.failedRequests };
          if (rendered.consoleErrors.length) findings.push({ severity: "medium", finding: `${rendered.consoleErrors.length} console error(s) in the browser.` });
          if (rendered.failedRequests.length) findings.push({ severity: "medium", finding: `${rendered.failedRequests.length} request(s) failed while loading.` });
        } catch (error) {
          browser = { skipped: error instanceof Error ? error.message : "The browser could not load the page." };
        }
      }
      return {
        data: {
          where: target.where,
          path: view.path,
          status: page.status,
          ms: page.ms,
          title: view.title,
          findings,
          ok: !findings.some((f) => f.severity === "high" || f.severity === "medium"),
          links: { on_page: links.length, checked },
          images: { total: html.images, without_alt: html.imagesWithoutAlt },
          fields_without_label: html.fieldsWithoutLabel,
          h1_headings: html.h1,
          browser,
        },
        targetType: "page",
        targetId: `${siteOf(target.agent).host}${view.path}`.slice(0, 200),
      };
    },
  },
];
