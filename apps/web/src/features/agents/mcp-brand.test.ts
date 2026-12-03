import { rawPrisma } from "@pubcommand/db";
import { afterAll, describe, expect, it } from "vitest";
import { mcpPublicLinks, safeClientUri } from "./mcp-brand";
import { checkListingUrl, parseListings } from "./mcp-listings";
import { authorizationServerMetadata, checkAuthorizeRequest, protectedResourceMetadata, registerClient } from "./oauth";

const links = mcpPublicLinks({ rootDomain: "pubcommand.com", requestHost: "acme.pubcommand.com" });

describe("PubCommand MCP public links", () => {
  it("points at the one app address and the public pages on the root domain", () => {
    expect(links.appMcpUrl).toBe("https://app.pubcommand.com/api/mcp");
    expect(links.docsUrl).toBe("https://pubcommand.com/mcp");
    expect(links.privacyUrl).toBe("https://pubcommand.com/privacy");
    expect(links.supportUrl).toBe("https://app.pubcommand.com/support");
    expect(links.termsUrl).toBeNull();
    expect(links.icons.map((icon) => icon.src)).toEqual(["https://pubcommand.com/brand/icon-512.png", "https://pubcommand.com/brand/icon.svg"]);
  });
});

describe("OAuth metadata", () => {
  it("names the PubCommand MCP and links its documentation and privacy pages", () => {
    expect(protectedResourceMetadata("https://app.pubcommand.com").resource_name).toBe("PubCommand MCP");
    const metadata = authorizationServerMetadata("https://app.pubcommand.com", links);
    expect(metadata).toMatchObject({ service_documentation: "https://pubcommand.com/mcp", op_policy_uri: "https://pubcommand.com/privacy" });
    expect(metadata).not.toHaveProperty("op_tos_uri");
    expect(authorizationServerMetadata("https://app.pubcommand.com", { ...links, termsUrl: "https://pubcommand.com/terms" })).toMatchObject({ op_tos_uri: "https://pubcommand.com/terms" });
  });

  it("keeps the old documentation link when no public links are given", () => {
    expect(authorizationServerMetadata("https://acme.pubcommand.com")).toMatchObject({ service_documentation: "https://acme.pubcommand.com/agents/help" });
  });
});

describe("client icon and home page from registration", () => {
  it("keeps only short https addresses", () => {
    expect(safeClientUri("https://claude.ai/images/claude.png")).toBe("https://claude.ai/images/claude.png");
    expect(safeClientUri("http://claude.ai/logo.png")).toBeNull();
    expect(safeClientUri("javascript:alert(1)")).toBeNull();
    expect(safeClientUri("data:image/png;base64,AAAA")).toBeNull();
    expect(safeClientUri("https://user:pass@example.com/logo.png")).toBeNull();
    expect(safeClientUri("https://localhost/logo.png")).toBeNull();
    expect(safeClientUri(`https://example.com/${"a".repeat(300)}`)).toBeNull();
    expect(safeClientUri(42)).toBeNull();
    expect(safeClientUri(undefined)).toBeNull();
  });
});

describe("directory listing addresses", () => {
  it("accepts https addresses on the assistant's own domains only", () => {
    expect(checkListingUrl("claudeUrl", "https://claude.ai/directory/pubcommand")).toEqual({ ok: true, url: "https://claude.ai/directory/pubcommand" });
    expect(checkListingUrl("claudeUrl", "https://www.claude.com/connectors/pubcommand")).toMatchObject({ ok: true });
    expect(checkListingUrl("chatgptUrl", "https://chatgpt.com/apps/pubcommand")).toMatchObject({ ok: true });
    expect(checkListingUrl("chatgptUrl", "https://openai.com/apps/pubcommand")).toMatchObject({ ok: true });
    expect(checkListingUrl("claudeUrl", "  ")).toEqual({ ok: true, url: undefined });
    expect(checkListingUrl("claudeUrl", "https://chatgpt.com/apps/pubcommand")).toMatchObject({ ok: false });
    expect(checkListingUrl("chatgptUrl", "http://chatgpt.com/apps/pubcommand")).toMatchObject({ ok: false });
    expect(checkListingUrl("claudeUrl", "https://claude.ai.evil.com/x")).toMatchObject({ ok: false });
    expect(checkListingUrl("claudeUrl", "https://evilclaude.ai/x")).toMatchObject({ ok: false });
    expect(checkListingUrl("claudeUrl", "not a url")).toMatchObject({ ok: false });
  });

  it("drops bad stored values instead of showing them", () => {
    expect(parseListings({ claudeUrl: "https://claude.ai/directory/x", chatgptUrl: "https://example.com/x" })).toEqual({ claudeUrl: "https://claude.ai/directory/x" });
    expect(parseListings(null)).toEqual({});
    expect(parseListings("junk")).toEqual({});
  });
});

describe("dynamic client registration (database)", () => {
  const ids: string[] = [];
  afterAll(async () => {
    await rawPrisma().agentOauthClient.deleteMany({ where: { id: { in: ids } } });
  });

  it("stores a safe logo_uri and client_uri and shows them to the consent page", async () => {
    const result = await registerClient({
      client_name: "Claude",
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      logo_uri: "https://claude.ai/images/claude-logo.png",
      client_uri: "https://claude.ai",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const clientId = String(result.client.client_id);
    ids.push(clientId);
    expect(result.client).toMatchObject({ logo_uri: "https://claude.ai/images/claude-logo.png", client_uri: "https://claude.ai/" });
    const checked = await checkAuthorizeRequest({
      client_id: clientId,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      response_type: "code",
      code_challenge: "a".repeat(43),
      code_challenge_method: "S256",
    });
    expect(checked).toMatchObject({ ok: true, request: { clientName: "Claude", clientLogoUri: "https://claude.ai/images/claude-logo.png", clientUri: "https://claude.ai/" } });
  });

  it("ignores unsafe or long logo addresses", async () => {
    const result = await registerClient({
      client_name: "Someone",
      redirect_uris: ["https://example.com/callback"],
      logo_uri: "http://example.com/logo.png",
      client_uri: `https://example.com/${"x".repeat(400)}`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    ids.push(String(result.client.client_id));
    expect(result.client).not.toHaveProperty("logo_uri");
    expect(result.client).not.toHaveProperty("client_uri");
    const row = await rawPrisma().agentOauthClient.findUnique({ where: { id: String(result.client.client_id) } });
    expect(row).toMatchObject({ logoUri: null, clientUri: null });
  });
});
