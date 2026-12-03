import { rawPrisma } from "@pubcommand/db";

/**
 * The PubCommand MCP's directory listings (platform setting `mcp_listings`). Once Claude's connector
 * directory or ChatGPT's app directory lists the PubCommand MCP, a super admin pastes the listing
 * address in the console (AI Agents MCP → Connectors) and the Connect cards switch to one-click
 * "Add to Claude" / "Add to ChatGPT" buttons. No deploy needed. Empty = custom connector steps only.
 */

export const MCP_LISTINGS_SETTING = "mcp_listings";

export type McpListings = { claudeUrl?: string; chatgptUrl?: string };

const ALLOWED_HOSTS: Record<keyof McpListings, readonly string[]> = {
  claudeUrl: ["claude.ai", "claude.com"],
  chatgptUrl: ["chatgpt.com", "openai.com"],
};

/** A listing address: https on the assistant's own domain (or a subdomain of it), no credentials, at most 500 characters. */
export function checkListingUrl(field: keyof McpListings, value: string): { ok: true; url: string | undefined } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, url: undefined };
  const label = field === "claudeUrl" ? "Claude" : "ChatGPT";
  const domains = ALLOWED_HOSTS[field];
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: `The ${label} listing address is not a web address.` };
  }
  const host = url.hostname.toLowerCase();
  const allowed = domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  if (url.protocol !== "https:" || url.username || url.password || !allowed || trimmed.length > 500) {
    return { ok: false, error: `The ${label} listing address must be an https address on ${domains.join(" or ")}.` };
  }
  return { ok: true, url: url.toString() };
}

/** Keeps only valid addresses (a bad stored value is ignored, never shown as a button). */
export function parseListings(value: unknown): McpListings {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const out: McpListings = {};
  for (const field of ["claudeUrl", "chatgptUrl"] as const) {
    const raw = input[field];
    if (typeof raw !== "string") continue;
    const checked = checkListingUrl(field, raw);
    if (checked.ok && checked.url) out[field] = checked.url;
  }
  return out;
}

export async function readMcpListings(): Promise<McpListings> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: MCP_LISTINGS_SETTING } }).catch(() => null);
  return parseListings(row?.value);
}

export async function writeMcpListings(listings: McpListings, actorId: string): Promise<McpListings> {
  const value = parseListings(listings);
  await rawPrisma().platformSetting.upsert({
    where: { key: MCP_LISTINGS_SETTING },
    create: { key: MCP_LISTINGS_SETTING, value, updatedById: actorId },
    update: { value, updatedById: actorId },
  });
  return value;
}
