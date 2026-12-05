import { describe, expect, it } from "vitest";
import { openRouterWebPlugin, webSearchRequest } from "./provider";

const openrouter = { OPENROUTER_API_KEY: "sk-or-test" } as NodeJS.ProcessEnv;
const anthropic = { ANTHROPIC_API_KEY: "sk-ant-test" } as NodeJS.ProcessEnv;

describe("web search for any model", () => {
  it("uses Anthropic's search tool for Claude models", () => {
    const search = webSearchRequest("anthropic/claude-opus-5.5", { maxUses: 4, allowedDomains: ["example.com"] }, openrouter);
    expect("tools" in search && search.tools[0]).toMatchObject({ name: "web_search", max_uses: 4, allowed_domains: ["example.com"] });
  });

  it("uses Anthropic's search tool on Anthropic itself", () => {
    expect("tools" in webSearchRequest("claude-opus-5-5", {}, anthropic)).toBe(true);
  });

  it("uses OpenRouter's web plugin for other models", () => {
    const search = webSearchRequest("openai/gpt-6", { maxUses: 3 }, openrouter);
    expect(search).toEqual({ plugins: [{ id: "web", max_results: 6 }] });
  });

  it("lets Grok search natively, which covers X", () => {
    expect(openRouterWebPlugin("x-ai/grok-5", {})).toMatchObject({ id: "web", engine: "native" });
  });

  it("keeps results between 3 and 10 and passes preferred sites as a hint", () => {
    expect(openRouterWebPlugin("google/gemini-4", { maxUses: 1 }).max_results).toBe(3);
    expect(openRouterWebPlugin("google/gemini-4", { maxUses: 50 }).max_results).toBe(10);
    expect(openRouterWebPlugin("google/gemini-4", { allowedDomains: ["a.com", "b.com"] }).search_prompt).toContain("a.com, b.com");
  });
});
