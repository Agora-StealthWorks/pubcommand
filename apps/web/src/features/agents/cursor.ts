/**
 * Cursor (the AI code editor, called GrokBot everywhere in PubCommand; it runs Grok, Claude, GPT and other models) connects to
 * PubCommand's MCP server like any MCP client. These build its one-click install link
 * (cursor.com/docs/mcp/install-links) and its mcp.json entry.
 */

/** The install links' `config`: base64 of the server entry (only the address; GrokBot signs in with OAuth). */
export function cursorConfigParam(mcpUrl: string): string {
  return Buffer.from(JSON.stringify({ url: mcpUrl }), "utf8").toString("base64");
}

/** Opens GrokBot (Cursor) directly with PubCommand added as an MCP server. Browsers may drop this custom-scheme link silently. */
export function cursorInstallLink(name: string, mcpUrl: string): string {
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(cursorConfigParam(mcpUrl))}`;
}

/**
 * The web install page for the same server (Cursor's "Add to Cursor" link): an https page that asks to open
 * GrokBot and then installs it. More reliable from a web page than the custom-scheme link.
 */
export function cursorWebInstallLink(name: string, mcpUrl: string): string {
  return `https://cursor.com/en/install-mcp?name=${encodeURIComponent(name)}&config=${encodeURIComponent(cursorConfigParam(mcpUrl))}`;
}

/** The mcp.json entry (~/.cursor/mcp.json or .cursor/mcp.json). With a key: header auth; without: Cursor signs in with OAuth. */
export function cursorMcpJson(name: string, mcpUrl: string, key?: string): string {
  const server: Record<string, unknown> = { url: mcpUrl };
  if (key) server.headers = { Authorization: `Bearer ${key}` };
  return JSON.stringify({ mcpServers: { [name]: server } }, null, 2);
}
