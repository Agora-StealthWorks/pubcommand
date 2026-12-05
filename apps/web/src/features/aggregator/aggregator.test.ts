import { beforeAll, describe, expect, it } from "vitest";
import { AGGREGATOR_TOOLS } from "../agents/aggregator-tools";
import { GROKBOT_INSTRUCTIONS } from "./grokbot";
import { cookieHeader, hostMatches, loginDomain, seal, unseal } from "./logins";

beforeAll(() => {
  process.env.AUTH_SECRET ??= "test-secret-at-least-16-characters";
});

describe("website logins", () => {
  it("encrypts secrets so only this app can read them back", () => {
    const cipher = seal("hunter2-password");
    expect(cipher).not.toContain("hunter2");
    expect(unseal(cipher)).toBe("hunter2-password");
    expect(unseal(null)).toBeNull();
  });
  it("reads the site of a login and only matches that site and its subdomains", () => {
    expect(loginDomain("https://www.Example.com/login")).toBe("example.com");
    expect(loginDomain("not a site")).toBeNull();
    expect(hostMatches("research.example.com", "example.com")).toBe(true);
    expect(hostMatches("example.com.evil.net", "example.com")).toBe(false);
    expect(hostMatches("notexample.com", "example.com")).toBe(false);
  });
  it("turns Set-Cookie headers into one Cookie header, last value wins", () => {
    expect(cookieHeader(["sid=1; Path=/; HttpOnly", "pref=a", "sid=2; Secure", "bad"])).toBe("sid=2; pref=a");
  });
});

describe("GrokBot", () => {
  it("names only tools that exist, and the write tools need aggregator.write", () => {
    const names = AGGREGATOR_TOOLS.map((tool) => tool.name);
    for (const name of GROKBOT_INSTRUCTIONS.match(/\b[a-z]+_aggregator_[a-z]+\b/g) ?? []) expect(names).toContain(name);
    for (const tool of AGGREGATOR_TOOLS) expect(tool.effect === "read" || tool.permission === "aggregator.write").toBe(true);
  });
  it("is offered only to organization agents whose organization has the app", () => {
    const ctx = (scope: "organization" | "platform", modules: string[]) =>
      ({ scope, subject: { entitledModuleIds: modules }, brands: [] }) as unknown as Parameters<(typeof AGGREGATOR_TOOLS)[number]["available"]>[0];
    for (const tool of AGGREGATOR_TOOLS) {
      expect(tool.available(ctx("platform", ["aggregator"]))).toBe(false);
      expect(tool.available(ctx("organization", []))).toBe(false);
    }
  });
});
