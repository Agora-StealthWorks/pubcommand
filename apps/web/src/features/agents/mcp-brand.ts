import { buildSiteUrl } from "@pubcommand/core";

/**
 * The PubCommand MCP's public identity: its name, owner, public pages and icons, as Claude, ChatGPT,
 * Cursor and directory listings show them. One place, so the server info, the OAuth metadata, the
 * Connect cards and the consent pages all say the same thing.
 */

/** The server's name everywhere it is shown (connectors, listings, the Cursor deeplink, consent pages). */
export const MCP_NAME = "PubCommand MCP";
/** Short id for config files and CLI commands (`claude mcp add … pubcommand-mcp`). */
export const MCP_SLUG = "pubcommand-mcp";

export type McpPublicLinks = {
  /** The one MCP address for every organization: app.<root>/api/mcp. */
  appMcpUrl: string;
  /** Public pages on the marketing host (the listings' documentation and privacy links). */
  docsUrl: string;
  privacyUrl: string;
  /** Platform Support in the app (sign-in needed): the support contact. */
  supportUrl: string;
  /** No terms page yet: null keeps op_tos_uri out of the metadata. */
  termsUrl: string | null;
  icons: { src: string; mimeType: string; sizes?: string[] }[];
};

export function mcpPublicLinks(input: { rootDomain: string; requestHost: string }): McpPublicLinks {
  const marketing = (pathname: string) => buildSiteUrl({ ...input, site: { kind: "marketing" }, pathname });
  return {
    appMcpUrl: buildSiteUrl({ ...input, site: { kind: "app" }, pathname: "/api/mcp" }),
    docsUrl: marketing("/mcp"),
    supportUrl: buildSiteUrl({ ...input, site: { kind: "app" }, pathname: "/support" }),
    privacyUrl: marketing("/privacy"),
    termsUrl: null,
    icons: [
      { src: marketing("/brand/icon-512.png"), mimeType: "image/png", sizes: ["512x512"] },
      { src: marketing("/brand/icon.svg"), mimeType: "image/svg+xml", sizes: ["any"] },
    ],
  };
}

/**
 * A connecting app's logo_uri / client_uri from dynamic client registration, kept only when it is a
 * short https address without credentials (shown as an <img> or link on the consent page). Anything else: null.
 */
export function safeClientUri(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 300) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) return null;
  return url.toString();
}
