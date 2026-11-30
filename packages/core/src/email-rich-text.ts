/**
 * The small rich-text format used by the body of PubCommand's system emails (Admin → Emails, the
 * editor's toolbar): paragraphs (left, centred or right), bold, italic, underline, strikethrough, links, bulleted
 * and numbered lists and line breaks. Everything else is dropped. Pure: no I/O, no DOM.
 *
 * One parser serves three outputs: the stored form (`cleanRichBody`, plain tags, no styles), the
 * email HTML (`richBodyEmailHtml`, inline styles for Outlook and Gmail) and the plain-text version
 * (`richBodyText`). Text is always re-escaped, so whatever is pasted in cannot inject markup.
 */

type Align = "left" | "center" | "right";
type Token =
  | { kind: "open"; tag: "p"; align: Align | null }
  | { kind: "open"; tag: "a"; href: string }
  | { kind: "open"; tag: "strong" | "em" | "u" | "s" | "ul" | "ol" | "li" }
  | { kind: "close"; tag: string }
  | { kind: "br" }
  | { kind: "text"; text: string };

const INLINE: Record<string, "strong" | "em" | "u" | "s"> = { b: "strong", strong: "strong", i: "em", em: "em", u: "u", s: "s", strike: "s", del: "s" };
const BLOCK = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"]);
const SKIP = new Set(["script", "style", "head", "title", "template", "noscript", "textarea", "select", "iframe", "object"]);

/** True when a body is in the rich format (the editor saves HTML), false for the older plain-text bodies. */
export function isRichBody(body: string): boolean {
  return /<\/?(p|div|br|ul|ol|li|b|strong|i|em|u|s|a|h[1-6]|blockquote)\b[^>]*>/i.test(body);
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, name: string) => {
    const lower = name.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    if (lower === "nbsp") return " ";
    const code = lower.startsWith("#x") ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function attribute(attrs: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? "") : null;
}

function alignOf(attrs: string): Align | null {
  const style = attribute(attrs, "style") ?? "";
  const value = (/text-align\s*:\s*(left|center|right|start|end)/i.exec(style)?.[1] ?? attribute(attrs, "align") ?? "").toLowerCase();
  if (value === "center" || value === "right") return value;
  if (value === "left" || value === "start") return "left";
  if (value === "end") return "right";
  return null;
}

/** Only web and mail links. */
export function safeRichLink(value: string | null): string | null {
  const href = (value ?? "").trim();
  if (/^mailto:[^\s<>"]+$/i.test(href)) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Reads any HTML into the allowed tokens, with a well-formed structure (every paragraph and list closed). */
function parse(html: string): Token[] {
  const out: Token[] = [];
  const stack: string[] = [];
  let skipping: string | null = null;
  // Lists inside a list item are flattened into it; count them so their closing tags don't close the outer list.
  let nestedLists = 0;
  const closeTo = (depth: number) => {
    while (stack.length > depth) out.push({ kind: "close", tag: stack.pop()! });
  };
  const ensureBlock = () => {
    if (stack.length === 0) {
      out.push({ kind: "open", tag: "p", align: null });
      stack.push("p");
    } else if (stack[stack.length - 1] === "ul" || stack[stack.length - 1] === "ol") {
      out.push({ kind: "open", tag: "li" });
      stack.push("li");
    }
  };
  const inList = () => stack.includes("li");
  const pattern = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
  for (const match of html.matchAll(pattern)) {
    const [whole, slash, rawName, attrs = "", text] = match;
    if (whole.startsWith("<!--")) continue;
    if (rawName === undefined) {
      if (skipping) continue;
      const value = decodeEntities(text ?? whole).replace(/\s+/g, " ");
      if (!value.trim() && (stack.length === 0 || ["ul", "ol"].includes(stack[stack.length - 1]!))) continue;
      ensureBlock();
      out.push({ kind: "text", text: value });
      continue;
    }
    const name = rawName.toLowerCase();
    const closing = slash === "/";
    if (skipping) {
      if (closing && name === skipping) skipping = null;
      continue;
    }
    if (SKIP.has(name)) {
      if (!closing && !/\/\s*$/.test(attrs)) skipping = name;
      continue;
    }
    if (name === "br") {
      if (stack.length > 0) out.push({ kind: "br" });
      continue;
    }
    if (BLOCK.has(name)) {
      if (inList()) {
        if (closing || stack[stack.length - 1] !== "li") out.push({ kind: "br" });
        continue;
      }
      closeTo(0);
      if (!closing) {
        out.push({ kind: "open", tag: "p", align: alignOf(attrs) });
        stack.push("p");
      }
      continue;
    }
    if (name === "ul" || name === "ol") {
      if (inList()) {
        if (!closing) nestedLists += 1;
        else if (nestedLists > 0) nestedLists -= 1;
        else closeTo(0);
        continue;
      }
      closeTo(0);
      if (!closing) {
        out.push({ kind: "open", tag: name });
        stack.push(name);
      }
      continue;
    }
    if (name === "li") {
      // An item of a sub-list continues the outer item on a new line.
      if (nestedLists > 0) {
        if (!closing && out[out.length - 1]?.kind !== "br") out.push({ kind: "br" });
        continue;
      }
      const list = Math.max(stack.lastIndexOf("ul"), stack.lastIndexOf("ol"));
      if (closing) {
        const at = stack.lastIndexOf("li");
        if (at >= 0) closeTo(at);
        continue;
      }
      if (list < 0) {
        closeTo(0);
        out.push({ kind: "open", tag: "ul" });
        stack.push("ul");
      } else closeTo(list + 1);
      out.push({ kind: "open", tag: "li" });
      stack.push("li");
      continue;
    }
    const inline = name === "a" ? "a" : INLINE[name];
    if (!inline) continue;
    if (closing) {
      const at = stack.lastIndexOf(inline);
      if (at >= 0) closeTo(at);
      continue;
    }
    if (inline === "a") {
      const href = safeRichLink(attribute(attrs, "href"));
      if (!href) continue;
      ensureBlock();
      out.push({ kind: "open", tag: "a", href });
    } else {
      ensureBlock();
      out.push({ kind: "open", tag: inline });
    }
    stack.push(inline);
  }
  closeTo(0);
  return dropEmptyBlocks(out);
}

/** Removes paragraphs and list items with no text (the editor leaves `<p><br></p>` for blank lines). */
function dropEmptyBlocks(tokens: Token[]): Token[] {
  const result: Token[] = [];
  const starts: number[] = [];
  const hasText: boolean[] = [];
  for (const token of tokens) {
    if (token.kind === "open" && (token.tag === "p" || token.tag === "li" || token.tag === "ul" || token.tag === "ol")) {
      starts.push(result.length);
      hasText.push(false);
      result.push(token);
      continue;
    }
    if (token.kind === "close" && (token.tag === "p" || token.tag === "li" || token.tag === "ul" || token.tag === "ol")) {
      // A line break at the very end of a paragraph or list item shows nothing; drop it.
      while (result.length && result[result.length - 1]!.kind === "br") result.pop();
      const start = starts.pop()!;
      const filled = hasText.pop()!;
      if (!filled) {
        result.length = start;
        continue;
      }
      if (hasText.length) hasText[hasText.length - 1] = true;
      result.push(token);
      continue;
    }
    if (token.kind === "text" && token.text.trim() && hasText.length) hasText[hasText.length - 1] = true;
    result.push(token);
  }
  return result;
}

type Serialize = { styled: boolean; fill?: (text: string) => string };

const P_STYLE = "margin:0 0 16px;font-size:15px;line-height:24px;color:#344054";
const LIST_STYLE = "margin:0 0 16px;padding:0 0 0 24px;font-size:15px;line-height:24px;color:#344054";

function serialize(tokens: Token[], options: Serialize): string {
  const fill = options.fill ?? ((text: string) => text);
  return tokens
    .map((token) => {
      if (token.kind === "text") return escapeText(fill(token.text));
      if (token.kind === "br") return "<br>";
      if (token.kind === "close") return `</${token.tag}>`;
      if (token.tag === "p") {
        const align = token.align ? `text-align:${token.align}` : "";
        if (options.styled) return `<p style="${P_STYLE}${align ? `;${align}` : ""}">`;
        return align ? `<p style="${align}">` : "<p>";
      }
      if (token.tag === "a") {
        const href = escapeText(token.href);
        return options.styled ? `<a href="${href}" style="color:#6d28d9;text-decoration:underline">` : `<a href="${href}">`;
      }
      if (options.styled && (token.tag === "ul" || token.tag === "ol")) return `<${token.tag} style="${LIST_STYLE}">`;
      if (options.styled && token.tag === "li") return `<li style="margin:0 0 4px">`;
      return `<${token.tag}>`;
    })
    .join("");
}

/** The stored form of a body: only the allowed tags, no styles except paragraph alignment. */
export function cleanRichBody(html: string): string {
  return serialize(parse(html), { styled: false });
}

/** The body as email HTML with inline styles. `fill` replaces placeholders in the text (never in links). */
export function richBodyEmailHtml(html: string, fill?: (text: string) => string): string {
  return serialize(parse(html), { styled: true, fill });
}

/** The body as plain-text blocks (paragraphs and lists), for the plain-text version of the email. */
export function richBodyText(html: string, fill?: (text: string) => string): string[] {
  const f = fill ?? ((text: string) => text);
  const blocks: string[] = [];
  let current = "";
  let listKind: "ul" | "ol" | null = null;
  let number = 0;
  const links: string[] = [];
  const flush = () => {
    const value = current
      .split("\n")
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .trim();
    if (value) blocks.push(value);
    current = "";
  };
  for (const token of parse(html)) {
    if (token.kind === "text") current += f(token.text);
    else if (token.kind === "br") current += "\n";
    else if (token.kind === "open") {
      if (token.tag === "p") flush();
      else if (token.tag === "ul" || token.tag === "ol") {
        flush();
        listKind = token.tag;
        number = 0;
      } else if (token.tag === "li") {
        number += 1;
        current += `${current ? "\n" : ""}${listKind === "ol" ? `${number}.` : "-"} `;
      } else if (token.tag === "a") links.push(token.href);
    } else if (token.kind === "close") {
      if (token.tag === "a") {
        const href = links.pop();
        if (href && !current.trimEnd().endsWith(href.replace(/^mailto:/i, ""))) current += ` (${href.replace(/^mailto:/i, "")})`;
      } else if (token.tag === "p" || token.tag === "ul" || token.tag === "ol") {
        flush();
        if (token.tag !== "p") listKind = null;
      }
    }
  }
  flush();
  return blocks;
}

/** An older plain-text body (blank line between paragraphs) as rich HTML, for loading into the editor. */
export function plainBodyToRich(paragraphs: string[]): string {
  return paragraphs.map((text) => `<p>${escapeText(text)}</p>`).join("");
}
