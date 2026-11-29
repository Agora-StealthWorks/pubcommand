import { createHash, randomBytes } from "node:crypto";
import { can, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendOrgAudit, loadAccessSubject, organizationHasModule, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { strToU8, zipSync } from "fflate";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * The VidRipper Chrome extension, as the original VidRipper had it: click it on
 * a promo page and it finds the video, captures the top of the page (the hero,
 * where the headline is) and the hero text in the person's own browser, then
 * sends them here. Because it runs in the browser, Cloudflare-gated sales pages
 * (which refuse our server) work.
 *
 * Each download is built for one person and one brand: it carries its own key
 * (`pcvr_…`). Only the key's SHA-256 is stored. Downloading again makes a new
 * key; "Turn off my extension keys" revokes them all.
 */

export const TOKEN_PREFIX = "pcvr_";

export function hashCaptureToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function bypass<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return fn(tx);
  });
}

/** A new key for this person and brand. Returns the key itself (shown nowhere; it goes into the download). */
export async function createCaptureToken(input: { organizationId: string; brandId: string; userId: string }): Promise<string> {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const row = await tenantDb(input.organizationId).intelCaptureToken.create({
    data: { organizationId: input.organizationId, brandId: input.brandId, userId: input.userId, prefix: token.slice(0, 12), tokenHash: hashCaptureToken(token) },
    select: { id: true },
  });
  await appendOrgAudit(input.organizationId, { actorId: input.userId, action: "intel.extension.key_created", targetType: "intel_capture_token", targetId: row.id });
  return token;
}

export async function revokeCaptureTokens(input: { organizationId: string; brandId: string; userId: string }): Promise<number> {
  const result = await tenantDb(input.organizationId).intelCaptureToken.updateMany({
    where: { brandId: input.brandId, userId: input.userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await appendOrgAudit(input.organizationId, { actorId: input.userId, action: "intel.extension.keys_revoked", targetType: "intel_capture_token", targetId: String(result.count) });
  return result.count;
}

export async function activeCaptureTokens(input: { organizationId: string; brandId: string; userId: string }) {
  return tenantDb(input.organizationId).intelCaptureToken.findMany({
    where: { brandId: input.brandId, userId: input.userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, prefix: true, createdAt: true, lastUsedAt: true },
  });
}

export type CaptureIdentity = { organizationId: string; orgSlug: string; brandId: string; userId: string; tokenId: string };

/**
 * Who a key belongs to, if it may still capture: not revoked, the person can
 * still change iSpy (intel.write) in that organization with the app turned on,
 * or, for the admin console's VidRipper, is still platform staff who manage the Brain.
 */
export async function identifyCaptureToken(token: string | null): Promise<CaptureIdentity | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const row = await bypass((tx) =>
    tx.intelCaptureToken.findUnique({
      where: { tokenHash: hashCaptureToken(token) },
      select: { id: true, organizationId: true, brandId: true, userId: true, revokedAt: true },
    }),
  );
  if (!row || row.revokedAt) return null;
  const org = await bypass((tx) => tx.organization.findUnique({ where: { id: row.organizationId }, select: { slug: true, deletedAt: true, suspendedAt: true } }));
  if (!org || org.deletedAt || org.suspendedAt) return null;
  let allowed = false;
  if (org.slug === CONSOLE_ORG_SLUG) {
    const staff = await rawPrisma().platformStaff.findUnique({ where: { userId: row.userId } });
    allowed = Boolean(staff && !staff.disabledAt && platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain));
  } else if (await organizationHasModule(row.organizationId, "intel")) {
    const subject = await loadAccessSubject(row.organizationId, row.userId, moduleRegistry.permissionModules());
    allowed = Boolean(subject && can(subject, "intel.write", { organizationId: row.organizationId, brandId: row.brandId }));
  }
  if (!allowed) return null;
  await bypass((tx) => tx.intelCaptureToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })).catch(() => undefined);
  return { organizationId: row.organizationId, orgSlug: org.slug, brandId: row.brandId, userId: row.userId, tokenId: row.id };
}

// ── The extension itself ────────────────────────────────────────────────────

export const EXTENSION_VERSION = "2.0.0";

/** The page-context function: finds the video, the hero text, then scrolls to the top for the screenshot. */
const DETECT = String.raw`function detectVideo() {
  var page = location.href, found = null;
  function abs(u) { try { return new URL(u, page).toString(); } catch (e) { return null; } }
  function wistia(id) { return id ? 'https://fast.wistia.com/medias/' + id : null; }
  // Wistia: the async div, the <wistia-player> element, data attributes.
  var w = document.querySelector('[class*="wistia_async_"]');
  if (w) { var c = String(w.className), i = c.indexOf('wistia_async_'); if (i >= 0) found = wistia(c.substring(i + 13).split(' ')[0]); }
  if (!found) { var wp = document.querySelector('wistia-player[media-id]'); if (wp) found = wistia(wp.getAttribute('media-id')); }
  if (!found) { var wd = document.querySelector('[data-wistia-id],[data-wistia-media-id]'); if (wd) found = wistia(wd.getAttribute('data-wistia-id') || wd.getAttribute('data-wistia-media-id')); }
  // Brightcove.
  if (!found) {
    var bc = document.querySelector('[data-video-id][data-account]') || document.querySelector('video-js[data-video-id]');
    if (bc) { var v = bc.getAttribute('data-video-id'), a = bc.getAttribute('data-account'), pl = bc.getAttribute('data-player') || 'default'; if (v && a) found = 'https://players.brightcove.net/' + a + '/' + pl + '_default/index.html?videoId=' + v; }
  }
  // Vidalytics: the embed div plus the account in its loader script.
  if (!found) {
    var vel = document.querySelector('[id^="vidalytics_embed_"]');
    var scripts = Array.prototype.slice.call(document.querySelectorAll('script[src*="fast.vidalytics.com/embeds/"]'));
    if (vel || scripts.length) {
      var vid = vel ? vel.id.substring('vidalytics_embed_'.length) : '', acc = '';
      for (var s = 0; s < scripts.length; s++) { var parts = scripts[s].src.split('/'), e = parts.indexOf('embeds'); if (e >= 0 && parts[e + 1]) { acc = parts[e + 1]; if (!vid && parts[e + 2]) vid = parts[e + 2]; break; } }
      if (vid && acc) found = 'https://fast.vidalytics.com/embeds/' + acc + '/' + vid + '/';
    }
  }
  // Players in iframes.
  if (!found) {
    var frames = document.querySelectorAll('iframe');
    for (var j = 0; j < frames.length && !found; j++) { var src = frames[j].src || ''; if (/wistia|brightcove|vimeo\.com|youtube\.com\/embed|youtube-nocookie|vidalytics|jwplayer|jwplatform/.test(src)) found = src; }
  }
  // What the player already loaded (works for players built by JavaScript).
  if (!found && window.performance && performance.getEntriesByType) {
    var entries = performance.getEntriesByType('resource');
    for (var k = 0; k < entries.length && !found; k++) {
      var name = entries[k].name || '';
      var m = name.match(/wistia\.(?:com|net)\/(?:embed\/)?medias\/([a-z0-9]{8,})/);
      if (m) found = wistia(m[1]);
      else if (/fast\.vidalytics\.com\/embeds\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+/.test(name)) found = name.replace(/(fast\.vidalytics\.com\/embeds\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+).*/, '$1/');
      else if (/\.m3u8(\?|$)/.test(name)) found = name;
    }
  }
  if (!found) { var vids = document.querySelectorAll('video'); for (var n = 0; n < vids.length && !found; n++) { var cs = vids[n].currentSrc || vids[n].src || ''; if (cs && cs.indexOf('blob:') !== 0) found = abs(cs); } }
  // The hero text: headings and large lines near the top, in page order (the headline is above the video).
  var lines = [], seen = {}, limit = 1400;
  var player = document.querySelector('[class*="wistia_"],wistia-player,[id^="vidalytics_embed_"],iframe,video,video-js');
  if (player) { var top = player.getBoundingClientRect().top + window.scrollY; if (top > 0) limit = Math.max(top + 250, 700); }
  var nodes = document.querySelectorAll('h1,h2,h3,h4,p,div,span,strong,b');
  for (var q = 0; q < nodes.length && lines.length < 40; q++) {
    var el = nodes[q], r = el.getBoundingClientRect(), y = r.top + window.scrollY;
    if (y > limit || r.height === 0) continue;
    if (el.children.length > 3 && !/^H[1-4]$/.test(el.tagName)) continue;
    var size = parseFloat(getComputedStyle(el).fontSize) || 0;
    if (!/^H[1-4]$/.test(el.tagName) && size < 18) continue;
    var t = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (t.length < 3 || t.length > 400 || seen[t]) continue;
    seen[t] = 1; lines.push(t);
  }
  window.scrollTo(0, 0);
  return { pageUrl: page, mediaUrl: found, title: document.title || '', heroText: lines.join('\n').slice(0, 3000) };
}`;

function backgroundJs(input: { apiBase: string; token: string; label: string }): string {
  return `// VidRipper for PubCommand (${input.label}). Click the toolbar button on a promo page: it finds the video,
// captures the top of the page (the headline) and its hero text in your browser, and sends them to
// PubCommand, which downloads the video, transcribes it with Rev AI, takes screenshots and reads the headline.
// Works on Cloudflare-protected pages because the page is read in your own browser.
// This copy carries your personal key. Do not share it; turn it off in iSpy -> Videos if it leaks.

const API = ${JSON.stringify(input.apiBase)};
const TOKEN = ${JSON.stringify(input.token)};

${DETECT}

function badge(tabId, text, color) {
  try {
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setBadgeBackgroundColor({ tabId, color: color || '#1f6feb' });
    if (text !== '…') setTimeout(() => { try { chrome.action.setBadgeText({ tabId, text: '' }); } catch (e) {} }, 5000);
  } catch (e) {}
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id || !/^https?:/.test(tab.url || '')) return;
  badge(tab.id, '…');
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: detectVideo });
    const found = (results && results[0] && results[0].result) || { pageUrl: tab.url };
    await new Promise((resolve) => setTimeout(resolve, 450));
    let screenshot = null;
    try { screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 }); } catch (e) {}
    const response = await fetch(API + '/api/intel/extension/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN },
      body: JSON.stringify({ ...found, screenshot, version: ${JSON.stringify(EXTENSION_VERSION)} }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || ('PubCommand answered ' + response.status));
    badge(tab.id, '✓', '#1a7f37');
    chrome.tabs.create({ url: API + (body.path || '/') });
  } catch (error) {
    badge(tab.id, '✕', '#d1242f');
    chrome.tabs.create({ url: API + ${JSON.stringify("/ispy/videos?error=")} + encodeURIComponent('VidRipper extension: ' + (error && error.message ? error.message : 'the capture failed')) });
  }
});
`;
}

/** The extension as a .zip for "Load unpacked", built for one person, brand and host. */
export function buildExtensionZip(input: { apiBase: string; token: string; label: string }): Uint8Array {
  const manifest = {
    manifest_version: 3,
    name: `VidRipper (${input.label})`.slice(0, 45),
    version: EXTENSION_VERSION,
    description: "Capture a promo video, its page and its headline into PubCommand VidRipper. Works on protected pages because it runs in your browser.",
    permissions: ["activeTab", "scripting", "tabs"],
    host_permissions: [`${input.apiBase}/*`],
    action: { default_title: "Capture this promo video with VidRipper" },
    background: { service_worker: "background.js" },
  };
  const readme = `VidRipper for PubCommand (${input.label})

1. Unzip this file. Keep the folder somewhere permanent (e.g. Documents).
2. In Chrome open chrome://extensions and turn on Developer mode (top right).
3. Click "Load unpacked" and choose this folder.
4. Pin "VidRipper" from the puzzle-piece menu so its button is always visible.
5. On a promo page with a video, click the VidRipper button. A check mark appears and the video opens in PubCommand.

This copy carries your personal key for ${input.label}. Do not share it.
To update: download it again from iSpy -> Videos, replace this folder's files and click reload on the VidRipper card in chrome://extensions.
`;
  return zipSync({
    "vidripper-extension/manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
    "vidripper-extension/background.js": strToU8(backgroundJs(input)),
    "vidripper-extension/README.txt": strToU8(readme),
  });
}
