import { strToU8, zipSync } from "fflate";
import { EXTENSION_ICON_PNG_BASE64 } from "./icon";

/**
 * The PubCommand Extension (Chrome, Manifest V3), built as a .zip for
 * "Load unpacked". One extension for everyone, with features inside it:
 *
 * - The person signs in to PubCommand from the popup (Chrome opens PubCommand's
 *   own page, app.<root>/extension/connect; the login page first when they are
 *   signed out). The extension then holds a personal key (`pcx_…`).
 * - The popup lists every organization and brand the person can work in
 *   (people often belong to several) and remembers the choice.
 * - Features are modules: `features/<id>.js` registers itself on
 *   `self.PCFeatures[id]` in the service worker, and the popup draws its panel
 *   from `FEATURE_PANELS[id]`. The server says which features each brand has
 *   (`GET /api/extension/me`). Today: VidRipper.
 *
 * VidRipper (as the original VidRipper's extension did): finds the video on the
 * open page, takes the visible top of the page (the hero, where the headline
 * is) and its hero text in the person's own browser, and sends them to
 * PubCommand. Works on Cloudflare-protected pages because the page is read in
 * the browser. The popup also has a field to send a pasted link instead.
 */

export const EXTENSION_NAME = "PubCommand Extension";
export const EXTENSION_VERSION = "3.2.0";

/** VidRipper's page-context function: finds the video and the hero text, then scrolls to the top for the screenshot. */
export const VIDRIPPER_DETECT = String.raw`function detectVideo() {
  var page = location.href, found = null;
  function abs(u) { try { return new URL(u, page).toString(); } catch (e) { return null; } }
  function wistia(id) { return id ? 'https://fast.wistia.com/medias/' + id : null; }
  var w = document.querySelector('[class*="wistia_async_"]');
  if (w) { var c = String(w.className), i = c.indexOf('wistia_async_'); if (i >= 0) found = wistia(c.substring(i + 13).split(' ')[0]); }
  if (!found) { var wp = document.querySelector('wistia-player[media-id]'); if (wp) found = wistia(wp.getAttribute('media-id')); }
  if (!found) { var wd = document.querySelector('[data-wistia-id],[data-wistia-media-id]'); if (wd) found = wistia(wd.getAttribute('data-wistia-id') || wd.getAttribute('data-wistia-media-id')); }
  if (!found) {
    var bc = document.querySelector('[data-video-id][data-account]') || document.querySelector('video-js[data-video-id]');
    if (bc) { var v = bc.getAttribute('data-video-id'), a = bc.getAttribute('data-account'), pl = bc.getAttribute('data-player') || 'default'; if (v && a) found = 'https://players.brightcove.net/' + a + '/' + pl + '_default/index.html?videoId=' + v; }
  }
  if (!found) {
    var vel = document.querySelector('[id^="vidalytics_embed_"]');
    var scripts = Array.prototype.slice.call(document.querySelectorAll('script[src*="fast.vidalytics.com/embeds/"]'));
    if (vel || scripts.length) {
      var vid = vel ? vel.id.substring('vidalytics_embed_'.length) : '', acc = '';
      for (var s = 0; s < scripts.length; s++) { var parts = scripts[s].src.split('/'), e = parts.indexOf('embeds'); if (e >= 0 && parts[e + 1]) { acc = parts[e + 1]; if (!vid && parts[e + 2]) vid = parts[e + 2]; break; } }
      if (vid && acc) found = 'https://fast.vidalytics.com/embeds/' + acc + '/' + vid + '/';
    }
  }
  if (!found) {
    var frames = document.querySelectorAll('iframe');
    for (var j = 0; j < frames.length && !found; j++) { var src = frames[j].src || ''; if (/wistia|brightcove|vimeo\.com|youtube\.com\/embed|youtube-nocookie|vidalytics|jwplayer|jwplatform/.test(src)) found = src; }
  }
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

const BACKGROUND_JS = `// PubCommand Extension: the service worker. It holds the sign-in, talks to PubCommand,
// and runs the features (features/<id>.js register themselves on self.PCFeatures).
importScripts('config.js', 'features/vidripper.js');

const TOKEN_KEY = 'pcToken';

async function getToken() {
  return (await chrome.storage.local.get(TOKEN_KEY))[TOKEN_KEY] || null;
}

async function api(path, init) {
  const token = await getToken();
  if (!token) throw Object.assign(new Error('Sign in to PubCommand first.'), { signedOut: true });
  const response = await fetch(self.PC.API + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init && init.headers), Authorization: 'Bearer ' + token, 'X-PubCommand-Extension': self.PC.VERSION },
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    await chrome.storage.local.remove(TOKEN_KEY);
    throw Object.assign(new Error(body.error || 'Your sign-in ended. Sign in to PubCommand again.'), { signedOut: true });
  }
  if (!response.ok) throw new Error(body.error || ('PubCommand answered ' + response.status));
  return body;
}

async function signIn() {
  const state = crypto.randomUUID().replace(/-/g, '');
  const redirect = chrome.identity.getRedirectURL('connected');
  const url = self.PC.API + '/extension/connect?redirect_uri=' + encodeURIComponent(redirect) + '&state=' + state;
  const done = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  const params = new URLSearchParams(new URL(done).hash.slice(1));
  if (params.get('error')) throw new Error(params.get('error'));
  if (params.get('state') !== state || !params.get('token')) throw new Error('The sign-in did not finish. Try again.');
  await chrome.storage.local.set({ [TOKEN_KEY]: params.get('token') });
  return api('/api/extension/me');
}

async function signOut() {
  try { await api('/api/extension/signout', { method: 'POST', body: '{}' }); } catch (e) {}
  await chrome.storage.local.remove(TOKEN_KEY);
  return { signedOut: true };
}

async function handle(message) {
  if (message.type === 'me') return (await getToken()) ? api('/api/extension/me') : { signedOut: true };
  if (message.type === 'signin') return signIn();
  if (message.type === 'signout') return signOut();
  if (message.type === 'feature') {
    const feature = (self.PCFeatures || {})[message.feature];
    if (!feature || typeof feature[message.action] !== 'function') throw new Error('This extension does not have that feature. Download the latest PubCommand Extension.');
    return feature[message.action]({ api, open: (url) => chrome.tabs.create({ url }) }, message.payload || {});
  }
  throw new Error('Unknown request.');
}

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  handle(message).then(reply, (error) => reply({ error: (error && error.message) || 'Something went wrong.', signedOut: Boolean(error && error.signedOut) }));
  return true;
});
`;

/** VidRipper's page-context function for an HTML transcript page: the page's copy, as the browser shows it. */
export const VIDRIPPER_PAGE_COPY = String.raw`function pageCopy() {
  var root = document.querySelector('main, article, [role="main"]') || document.body;
  var text = (root.innerText || '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (root !== document.body && text.length < 2000) text = (document.body.innerText || '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { copy: text.slice(0, 600000) };
}`;

const VIDRIPPER_JS = `// PubCommand Extension feature: VidRipper. Captures a promo from the open page in your own browser, into the
// chosen organization and brand: the video (or, on an HTML transcript page, the page's copy), the top of the page
// (its headline), the hero text, and the whole page top to bottom (the page's PDF).
self.PCFeatures = self.PCFeatures || {};

${VIDRIPPER_DETECT}

${VIDRIPPER_PAGE_COPY}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function inPage(tabId, func, args) {
  const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] });
  return results && results[0] ? results[0].result : null;
}

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// The whole page, top to bottom: scroll a screen at a time and take each (Chrome allows two a second), hide
// fixed and sticky bars after the first so they do not repeat, then stitch the screens into JPEG pieces.
async function fullPage(tabId, windowId) {
  // Smooth scrolling (Bootstrap pages) would move the page after we read its position: turn it off while capturing.
  // Lazy images (most long sales pages) load only near the screen: scroll through once, ask for them all, and wait up
  // to 10 seconds for them.
  await inPage(tabId, async () => {
    document.documentElement.setAttribute('data-pc-scroll', document.documentElement.style.scrollBehavior || '');
    document.documentElement.style.setProperty('scroll-behavior', 'auto', 'important');
    for (let y = 0; y < document.documentElement.scrollHeight && y < 60000; y += window.innerHeight) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((done) => setTimeout(done, 80));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    const images = Array.from(document.images);
    images.forEach((img) => { if (img.loading === 'lazy') img.loading = 'eager'; });
    await Promise.race([
      Promise.all(images.filter((img) => !img.complete).map((img) => new Promise((done) => { img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true }); }))),
      new Promise((done) => setTimeout(done, 10000)),
    ]);
  });
  const size = await inPage(tabId, () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const doc = document.documentElement, body = document.body || doc;
    return { height: Math.max(doc.scrollHeight, body.scrollHeight), view: window.innerHeight };
  });
  if (!size || !size.view) return [];
  const total = Math.min(size.height, 60000);
  const screens = [];
  for (let y = 0; y < total && screens.length < 100; y += size.view) {
    await inPage(tabId, (to) => window.scrollTo({ top: to, behavior: 'instant' }), [y]);
    await sleep(650);
    // Where the page really is now (the last screen stops short of the end).
    const top = await inPage(tabId, () => window.scrollY);
    try { screens.push({ top: top || 0, url: await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 82 }) }); } catch (e) { break; }
    if (screens.length === 1) {
      await inPage(tabId, () => {
        document.querySelectorAll('body *').forEach((el) => {
          const position = getComputedStyle(el).position;
          if (position === 'fixed' || position === 'sticky') { el.setAttribute('data-pc-hidden', el.style.visibility || ''); el.style.setProperty('visibility', 'hidden', 'important'); }
        });
      });
    }
  }
  await inPage(tabId, () => {
    document.querySelectorAll('[data-pc-hidden]').forEach((el) => { el.style.visibility = el.getAttribute('data-pc-hidden'); el.removeAttribute('data-pc-hidden'); });
    const root = document.documentElement;
    root.style.scrollBehavior = root.getAttribute('data-pc-scroll') || '';
    root.removeAttribute('data-pc-scroll');
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  if (!screens.length) return [];
  const bitmaps = [];
  for (const screen of screens) bitmaps.push({ top: screen.top, image: await createImageBitmap(await (await fetch(screen.url)).blob()) });
  const width = Math.min(bitmaps[0].image.width, 1400);
  const scale = width / bitmaps[0].image.width;
  const perCss = (bitmaps[0].image.height * scale) / size.view;
  const pieceCss = Math.max(size.view, Math.floor(3200 / perCss));
  const pieces = [];
  for (let from = 0; from < total; from += pieceCss) {
    const to = Math.min(total, from + pieceCss);
    const canvas = new OffscreenCanvas(width, Math.max(1, Math.round((to - from) * perCss)));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const shot of bitmaps) {
      if (shot.top + size.view <= from || shot.top >= to) continue;
      ctx.drawImage(shot.image, 0, Math.round((shot.top - from) * perCss), width, Math.round(shot.image.height * scale));
    }
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
    pieces.push({ data: 'data:image/jpeg;base64,' + base64(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
  }
  return pieces;
}

function promoFields(payload) {
  return payload.nonAgora ? { nonAgora: true, promoName: payload.promoName || '' } : { creativeCode: payload.creativeCode || '' };
}

async function capture(ctx, payload, kind) {
  const { tabId, windowId, organizationId, brandId } = payload;
  const found = (await inPage(tabId, detectVideo)) || {};
  const copy = kind === 'page' ? ((await inPage(tabId, pageCopy)) || {}).copy : null;
  if (kind === 'page' && (!copy || copy.length < 200)) throw new Error('No transcript text was found on this page.');
  await sleep(450);
  let screenshot = null;
  try { screenshot = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 85 }); } catch (e) {}
  let pageShots = [];
  try { pageShots = await fullPage(tabId, windowId); } catch (e) {}
  const body = { organizationId, brandId, ...promoFields(payload), ...found, kind, screenshot, pageShots };
  if (kind === 'page') { body.copy = copy; delete body.mediaUrl; }
  const result = await ctx.api('/api/extension/vidripper/capture', { method: 'POST', body: JSON.stringify(body) });
  ctx.open(result.url);
  return { ...result, foundVideo: Boolean(found.mediaUrl), pieces: pageShots.length };
}

self.PCFeatures.vidripper = {
  capturePage(ctx, payload) {
    return capture(ctx, payload, 'video');
  },
  captureTranscript(ctx, payload) {
    return capture(ctx, payload, 'page');
  },
  async captureUrl(ctx, payload) {
    const { url, organizationId, brandId } = payload;
    const result = await ctx.api('/api/extension/vidripper/capture', { method: 'POST', body: JSON.stringify({ organizationId, brandId, ...promoFields(payload), pageUrl: url }) });
    ctx.open(result.url);
    return result;
  },
};
`;

const POPUP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>PubCommand</title>
<link rel="stylesheet" href="popup.css">
</head>
<body>
  <header><img src="icon.png" alt="" width="24" height="24"><strong>PubCommand</strong></header>
  <main id="app"><p class="muted">Loading…</p></main>
  <script src="popup.js"></script>
</body>
</html>
`;

const POPUP_CSS = `:root { color-scheme: light dark; --ink: #101828; --muted: #667085; --line: #e4e7ec; --bg: #ffffff; --canvas: #f9fafb; --accent: #1d4ed8; --danger: #b42318; --ok: #067647; }
@media (prefers-color-scheme: dark) { :root { --ink: #f2f4f7; --muted: #98a2b3; --line: #344054; --bg: #101828; --canvas: #1d2939; --accent: #6b9bff; --danger: #fda29b; --ok: #75e0a7; } }
* { box-sizing: border-box; }
body { margin: 0; width: 340px; font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--ink); background: var(--bg); }
header { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); font-size: 14px; }
main { padding: 12px 14px 14px; }
.muted { color: var(--muted); }
.small { font-size: 12px; }
label { display: block; font-weight: 600; margin: 0 0 4px; }
select, input { width: 100%; min-height: 32px; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); font: inherit; }
button { min-height: 32px; padding: 6px 12px; border: 0; border-radius: 6px; background: var(--accent); color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
button.secondary { background: var(--canvas); color: var(--ink); border: 1px solid var(--line); }
button.link { background: none; color: var(--accent); padding: 0; min-height: 0; font-weight: 500; }
button:disabled { opacity: .6; cursor: default; }
.panel { margin-top: 12px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--canvas); }
.panel h2 { margin: 0 0 2px; font-size: 13px; }
.row { display: flex; gap: 6px; margin-top: 8px; }
.row input { flex: 1; }
.full { width: 100%; margin-top: 8px; }
.check { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-weight: 500; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.divider { margin: 12px 0 0; padding-top: 10px; border-top: 1px solid var(--line); }
.status { margin-top: 10px; padding: 8px; border-radius: 6px; font-size: 12px; word-break: break-word; }
.status.ok { background: color-mix(in srgb, var(--ok) 14%, transparent); color: var(--ok); }
.status.err { background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); }
footer { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; }
`;

const POPUP_JS = `// PubCommand Extension: the popup. Sign in, pick the organization and brand, use a feature.
const WORKSPACE_KEY = 'pcWorkspace';
const app = document.getElementById('app');

function ask(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, (reply) => resolve(reply || { error: 'No answer from the extension.' })));
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null) node.append(child);
  return node;
}

function status(text, ok) {
  const old = app.querySelector('.status');
  if (old) old.remove();
  if (text) app.append(el('div', { class: 'status ' + (ok ? 'ok' : 'err') }, text));
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Each feature draws its own panel. Add a feature: register it here and in features/<id>.js.
const FEATURE_PANELS = {
  vidripper(workspace) {
    const code = el('input', { type: 'text', placeholder: 'e.g. WBIL6B01', id: 'vr-code', maxlength: '120', autocomplete: 'off' });
    const codeLabel = el('label', { for: 'vr-code', class: 'small', style: 'margin-top:8px' }, 'Creative code (links the promo\\'s stats)');
    const nonAgora = el('input', { type: 'checkbox', id: 'vr-non-agora', style: 'width:auto;min-height:0;margin:0' });
    const nonAgoraRow = el('label', { for: 'vr-non-agora', class: 'small check' }, nonAgora, 'Non-Agora (no creative code)');
    nonAgora.addEventListener('change', () => {
      codeLabel.textContent = nonAgora.checked ? 'Promo name (the name your team uses)' : 'Creative code (links the promo\\'s stats)';
      code.placeholder = nonAgora.checked ? 'e.g. Project AI Clone' : 'e.g. WBIL6B01';
      code.classList.toggle('mono', !nonAgora.checked);
      code.value = '';
    });
    const pageButton = el('button', { class: 'full' }, 'Capture this page\\'s video');
    const transcriptButton = el('button', { class: 'full secondary' }, 'Capture Transcript');
    const input = el('input', { type: 'url', placeholder: 'Or paste a page or video link' });
    const sendButton = el('button', { class: 'secondary' }, 'Send');
    async function run(action, payload, button) {
      button.disabled = true;
      status(action === 'captureUrl' ? '' : 'Capturing the page… keep this tab open until it finishes.', true);
      const promo = nonAgora.checked ? { nonAgora: true, promoName: code.value.trim() } : { creativeCode: code.value.trim() };
      const reply = await ask({ type: 'feature', feature: 'vidripper', action, payload: { ...payload, ...promo, organizationId: workspace.organizationId, brandId: workspace.brandId } });
      button.disabled = false;
      if (reply.error) return reply.signedOut ? render() : status(reply.error, false);
      if (action === 'captureTranscript') return status('Transcript page sent to VidRipper (its copy, headline and the full page). It opened in a new tab.', true);
      status(action === 'capturePage' && !reply.foundVideo ? 'Sent. No player was found on the page, so PubCommand will look for it; the page and its headline were captured.' : 'Sent to VidRipper. It opened in a new tab.', true);
    }
    async function onPage(action, button) {
      const tab = await activeTab();
      if (!tab || !/^https?:/.test(tab.url || '')) return status('Open the promo page first.', false);
      run(action, { tabId: tab.id, windowId: tab.windowId }, button);
    }
    pageButton.addEventListener('click', () => onPage('capturePage', pageButton));
    transcriptButton.addEventListener('click', () => onPage('captureTranscript', transcriptButton));
    sendButton.addEventListener('click', () => {
      const url = input.value.trim();
      if (!/^https?:\\/\\//.test(url)) return status('Paste an http(s) link.', false);
      run('captureUrl', { url }, sendButton);
    });
    code.classList.add('mono');
    return el('section', { class: 'panel' },
      el('h2', {}, 'VidRipper'),
      el('p', { class: 'muted small' }, 'Captures the promo video on this page, its headline and the whole page, then transcribes it with Rev AI.'),
      codeLabel,
      code,
      nonAgoraRow,
      pageButton,
      el('div', { class: 'row' }, input, sendButton),
      el('p', { class: 'muted small divider' }, 'HTML Transcript Page?'),
      transcriptButton);
  },
};

function signedOutView(message) {
  const button = el('button', { class: 'full' }, 'Sign in to PubCommand');
  button.addEventListener('click', async () => {
    button.disabled = true;
    const reply = await ask({ type: 'signin' });
    button.disabled = false;
    if (reply.error) return status(reply.error, false);
    render(reply);
  });
  app.replaceChildren(el('p', {}, 'Sign in with your PubCommand account to use the extension.'), button);
  if (message) status(message, false);
}

async function render(me) {
  me = me || (await ask({ type: 'me' }));
  if (me.signedOut || (me.error && !me.workspaces)) return signedOutView(me.error && !me.signedOut ? me.error : '');
  if (me.error) return signedOutView(me.error);
  const choices = [];
  for (const workspace of me.workspaces || []) for (const brand of workspace.brands) choices.push({ organizationId: workspace.organizationId, brandId: brand.id, label: workspace.organizationName + ' — ' + brand.name, features: brand.features });
  const saved = (await chrome.storage.local.get(WORKSPACE_KEY))[WORKSPACE_KEY];
  let current = choices.find((choice) => saved && choice.organizationId === saved.organizationId && choice.brandId === saved.brandId) || choices[0];
  const signOut = el('button', { class: 'link' }, 'Sign out');
  signOut.addEventListener('click', async () => { await ask({ type: 'signout' }); render({ signedOut: true }); });
  const who = el('p', { class: 'muted small' }, 'Signed in as ' + (me.user.name || me.user.email));
  if (!current) {
    app.replaceChildren(who, el('p', {}, 'None of your organizations has an extension feature you can use (VidRipper needs iSpy and permission to change it).'), el('footer', {}, signOut));
    return;
  }
  const select = el('select', { id: 'workspace' }, choices.map((choice, index) => el('option', { value: String(index), selected: choice === current }, choice.label)));
  const panels = el('div');
  function drawPanels() {
    panels.replaceChildren(...current.features.filter((id) => FEATURE_PANELS[id]).map((id) => FEATURE_PANELS[id](current)));
  }
  select.addEventListener('change', async () => {
    current = choices[Number(select.value)];
    await chrome.storage.local.set({ [WORKSPACE_KEY]: { organizationId: current.organizationId, brandId: current.brandId } });
    status('');
    drawPanels();
  });
  app.replaceChildren(who, el('label', { for: 'workspace' }, 'Organization and brand'), select, panels, el('footer', {}, el('span', { class: 'muted small' }, 'v' + chrome.runtime.getManifest().version), signOut));
  drawPanels();
}

render();
`;

/** The extension as a .zip for "Load unpacked", pointed at this PubCommand's app address. */
export function buildExtensionZip(input: { apiBase: string }): Uint8Array {
  const icon = Uint8Array.from(Buffer.from(EXTENSION_ICON_PNG_BASE64, "base64"));
  const icons = { "16": "icon.png", "32": "icon.png", "48": "icon.png", "128": "icon.png" };
  const manifest = {
    manifest_version: 3,
    name: EXTENSION_NAME,
    version: EXTENSION_VERSION,
    description: "PubCommand in your browser. Capture promo videos and transcript pages with VidRipper, and more to come.",
    icons,
    action: { default_title: "PubCommand", default_popup: "popup.html", default_icon: icons },
    background: { service_worker: "background.js" },
    permissions: ["activeTab", "scripting", "storage", "identity"],
    host_permissions: [`${input.apiBase}/*`],
  };
  const config = `// Where this copy of the extension signs in and sends its work.\nself.PC = { API: ${JSON.stringify(input.apiBase)}, VERSION: ${JSON.stringify(EXTENSION_VERSION)} };\n`;
  const readme = `${EXTENSION_NAME} ${EXTENSION_VERSION}

1. Unzip this file. Keep the "pubcommand-extension" folder somewhere permanent (e.g. Documents).
2. In Chrome open chrome://extensions and turn on Developer mode (top right).
3. Click "Load unpacked" and choose the "pubcommand-extension" folder.
4. Pin "PubCommand Extension" from the puzzle-piece menu so its button is always visible.
5. Click the PubCommand button and sign in with your PubCommand account.
6. Pick the organization and brand, then use a feature (VidRipper: open a promo page and click "Capture this page's video").

To update: download it again (${input.apiBase}/extension), replace the folder's files and click reload on its card in chrome://extensions.
`;
  const dir = "pubcommand-extension";
  return zipSync({
    [`${dir}/manifest.json`]: strToU8(JSON.stringify(manifest, null, 2)),
    [`${dir}/config.js`]: strToU8(config),
    [`${dir}/background.js`]: strToU8(BACKGROUND_JS),
    [`${dir}/features/vidripper.js`]: strToU8(VIDRIPPER_JS),
    [`${dir}/popup.html`]: strToU8(POPUP_HTML),
    [`${dir}/popup.css`]: strToU8(POPUP_CSS),
    [`${dir}/popup.js`]: strToU8(POPUP_JS),
    [`${dir}/icon.png`]: icon,
    [`${dir}/README.txt`]: strToU8(readme),
  });
}
