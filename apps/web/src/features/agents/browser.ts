import { existsSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Browser } from "playwright-core";
import { AGENT_HEADER } from "./assertion";
import { bridgeBase, bridgeHeaders, checkViewPath, getPage, siteOf, viewPathAllowed, type BridgeAgent } from "./page-bridge";
import { isPrivateAddress } from "./remote-image";
import { ToolError } from "./tool-kit";

/**
 * Headless Chromium for platform agents (screenshot_page, qa_page): the page renders as the
 * agent (or as a role), like a person's browser would show it, read-only.
 *
 * - The browser asks for the site's real address (https://acme.pubcommand.com/funnels). Every
 *   request to that host is answered by this same server (127.0.0.1:PORT) with the agent's pass,
 *   so nothing for the site leaves the machine and the pass never reaches another host.
 * - Read-only: any request that is not GET/HEAD is cancelled (no server action, no form post, no
 *   view beacon), and so is every address the bridge never opens (sign-in, tracking, unsubscribe…).
 * - Other hosts (fonts, images on CDNs) load as for a visitor, except private networks.
 * - One page at a time per server, 30 seconds at most; the browser is closed after each page.
 *
 * Chromium comes from CHROMIUM_PATH (default /usr/bin/chromium, installed in the Docker image).
 */

export const RENDER_TIMEOUT_MS = 30_000;
const MAX_FULL_PAGE_HEIGHT = 8_000;
const VIEWPORTS = {
  desktop: { width: 1366, height: 900, isMobile: false, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 PubCommand-Agent/1.0" },
  mobile: { width: 390, height: 844, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 PubCommand-Agent/1.0" },
} as const;

export type Viewport = keyof typeof VIEWPORTS;
export type RenderOptions = { viewport: Viewport; fullPage: boolean; screenshot: boolean };
export type RenderResult = {
  path: string;
  status: number | null;
  title: string;
  ms: number;
  consoleErrors: string[];
  failedRequests: { url: string; status?: number; error?: string }[];
  blocked: string[];
  png?: Buffer;
  truncated?: boolean;
};

export function chromiumPath(): string {
  return process.env.CHROMIUM_PATH || "/usr/bin/chromium";
}

export function browserAvailable(): boolean {
  return existsSync(chromiumPath());
}

// One page at a time per server process (kept on globalThis: Next bundles routes separately).
const QUEUE = Symbol.for("pubcommand.agents.browserQueue");
type QueueHolder = { [QUEUE]?: Promise<unknown> };

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const holder = globalThis as QueueHolder;
  const run = (holder[QUEUE] ?? Promise.resolve()).catch(() => undefined).then(work);
  holder[QUEUE] = run.catch(() => undefined);
  return run;
}

/** Hosts the browser may load from besides the site itself: public addresses only. */
async function publicHost(hostname: string): Promise<boolean> {
  const name = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!name || name === "localhost" || name.endsWith(".localhost") || name.endsWith(".internal") || name.endsWith(".local")) return false;
  if (isIP(name)) return !isPrivateAddress(name);
  try {
    const addresses = await lookup(name, { all: true });
    return addresses.length > 0 && !addresses.some((entry) => isPrivateAddress(entry.address));
  } catch {
    return false;
  }
}

/** Requests that carry the agent pass: the top-level page and its static files only. */
const PASS_RESOURCES = new Set(["stylesheet", "script", "image", "font", "media"]);
export function withPass(request: { resourceType(): string; isNavigationRequest(): boolean; frame(): { parentFrame(): unknown } }): boolean {
  const type = request.resourceType();
  if (type === "document") {
    try {
      return request.isNavigationRequest() && request.frame().parentFrame() === null;
    } catch {
      return false;
    }
  }
  return PASS_RESOURCES.has(type);
}

async function offSiteAllowed(url: URL): Promise<boolean> {
  return (url.protocol === "https:" || url.protocol === "http:") && (await publicHost(url.hostname));
}

const short = (url: URL) => (url.pathname + url.search).slice(0, 200);
const push = <T,>(list: T[], item: T) => {
  if (list.length < 30) list.push(item);
};

export function renderPage(agent: BridgeAgent, path: string, options: RenderOptions): Promise<RenderResult> {
  if (!browserAvailable()) throw new ToolError("Screenshots are not set up on this server: Chromium was not found (CHROMIUM_PATH).");
  return enqueue(() => renderNow(agent, path, options));
}

async function renderNow(agent: BridgeAgent, path: string, options: RenderOptions): Promise<RenderResult> {
  const { chromium } = await import("playwright-core");
  const site = siteOf(agent);
  const origin = `${site.proto}://${site.host}`;
  // Where the page really is (its redirects, checked like the bridge's), so the browser's address
  // and relative links match what a person sees.
  const landed = await getPage(agent, checkViewPath(path), checkViewPath);
  const target = new URL(landed.path, origin);
  const viewport = VIEWPORTS[options.viewport];
  // One pass for the whole page (it lives two minutes; a page gets 30 seconds).
  const { "user-agent": _ua, ...passHeaders } = bridgeHeaders(agent);
  const { [AGENT_HEADER]: _pass, ...withoutPass } = passHeaders;
  const consoleErrors: string[] = [];
  const failedRequests: RenderResult["failedRequests"] = [];
  const blocked: string[] = [];
  let browser: Browser | null = null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void browser?.close().catch(() => undefined);
  }, RENDER_TIMEOUT_MS);
  const started = performance.now();
  try {
    browser = await chromium.launch({ executablePath: chromiumPath(), headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
      hasTouch: viewport.isMobile,
      userAgent: viewport.userAgent,
      deviceScaleFactor: 1,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    await context.route("**/*", async (route, request) => {
      let url: URL;
      try {
        url = new URL(request.url());
      } catch {
        return route.abort("blockedbyclient");
      }
      const method = request.method();
      if (method !== "GET" && method !== "HEAD") {
        push(blocked, `${method} ${url.host}${short(url)} (read-only)`);
        return route.abort("blockedbyclient");
      }
      if (url.host === site.host) {
        if (!viewPathAllowed(url.pathname)) {
          push(blocked, short(url));
          return route.abort("blockedbyclient");
        }
        try {
          // The pass goes only with the page itself (the top-level document) and its static files.
          // Scripts' own requests (fetch/XHR) and framed pages get no pass, so a script on the page
          // cannot read other pages with the agent's access.
          const headers: Record<string, string> = { ...request.headers(), ...(withPass(request) ? passHeaders : withoutPass) };
          delete headers.host;
          // Redirects are followed here, each hop checked: the browser would send a redirected
          // request straight to the network, past these checks.
          let current = url.pathname + url.search;
          for (let hop = 0; ; hop += 1) {
            const response = await route.fetch({ url: `${bridgeBase()}${current}`, headers, maxRedirects: 0, timeout: 20_000 });
            const location = response.headers().location;
            if (response.status() >= 300 && response.status() < 400 && location) {
              const next = new URL(location, origin);
              if (next.host !== site.host) {
                if (hop >= 5 || !(await offSiteAllowed(next))) {
                  push(blocked, `${next.host}${short(next)}`);
                  return route.abort("blockedbyclient");
                }
                return route.fulfill({ response });
              }
              if (hop >= 5 || !viewPathAllowed(next.pathname)) {
                push(blocked, short(next));
                return route.abort("blockedbyclient");
              }
              current = next.pathname + next.search;
              continue;
            }
            return route.fulfill({ response });
          }
        } catch {
          return route.abort("failed").catch(() => undefined);
        }
      }
      // Anywhere else: never the pass, never a private network, and every redirect hop checked
      // (Playwright does not call this handler again for a redirect's next address).
      const headers = request.headers();
      delete headers[AGENT_HEADER];
      try {
        let next = url;
        for (let hop = 0; ; hop += 1) {
          if (hop > 5 || !(await offSiteAllowed(next))) {
            push(blocked, `${next.host}${short(next)}`);
            return route.abort("blockedbyclient");
          }
          const response = await route.fetch({ url: next.toString(), headers, maxRedirects: 0, timeout: 20_000 });
          const location = response.headers().location;
          if (response.status() >= 300 && response.status() < 400 && location) {
            next = new URL(location, next);
            continue;
          }
          return route.fulfill({ response });
        }
      } catch {
        return route.abort("failed").catch(() => undefined);
      }
    });
    const page = await context.newPage();
    page.on("console", (message) => {
      // (The dev server's hot-reload socket is not part of the page.)
      if (message.type() === "error" && !message.text().includes("/_next/webpack-hmr")) push(consoleErrors, message.text().slice(0, 400));
    });
    page.on("pageerror", (error) => push(consoleErrors, `Uncaught: ${error.message}`.slice(0, 400)));
    page.on("requestfailed", (request) => {
      const error = request.failure()?.errorText ?? "failed";
      if (/BLOCKED_BY_CLIENT|ERR_ABORTED/.test(error)) return;
      push(failedRequests, { url: request.url().slice(0, 300), error });
    });
    page.on("response", (response) => {
      if (response.status() >= 400) push(failedRequests, { url: response.url().slice(0, 300), status: response.status() });
    });

    let status: number | null = null;
    try {
      const response = await page.goto(target.toString(), { waitUntil: "load", timeout: RENDER_TIMEOUT_MS - 5_000 });
      status = response?.status() ?? null;
    } catch (error) {
      if (timedOut) throw error;
      if (blocked.some((item) => /^\/login(\?|$)/.test(item))) throw new ToolError(agent.role ? `A member with the role "${agent.role}" cannot open that page (it sends them to sign in).` : "That page needs access this agent does not have.");
      throw new ToolError(`The page did not load: ${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}`);
    }
    await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => undefined);
    const final = new URL(page.url());
    const result: RenderResult = { path: short(final), status, title: (await page.title().catch(() => "")).slice(0, 200), ms: Math.round(performance.now() - started), consoleErrors, failedRequests, blocked };
    if (options.screenshot) {
      let clip: { x: number; y: number; width: number; height: number } | undefined;
      if (options.fullPage) {
        const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)).catch(() => 0);
        if (height > MAX_FULL_PAGE_HEIGHT) {
          clip = { x: 0, y: 0, width: viewport.width, height: MAX_FULL_PAGE_HEIGHT };
          result.truncated = true;
        }
      }
      result.png = await page.screenshot({ type: "png", fullPage: options.fullPage, ...(clip ? { clip } : {}), timeout: 10_000, animations: "disabled" });
    }
    return result;
  } catch (error) {
    if (timedOut) throw new ToolError(`The page took longer than ${RENDER_TIMEOUT_MS / 1000} seconds to load.`);
    if (error instanceof ToolError) throw error;
    console.error("[agents] browser failed", error);
    throw new ToolError(`The browser could not show that page: ${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}`);
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => undefined);
  }
}
