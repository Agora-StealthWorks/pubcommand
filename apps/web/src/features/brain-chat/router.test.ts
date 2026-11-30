import { beforeEach, describe, expect, it, vi } from "vitest";

const askJev = vi.fn();
vi.mock("@pubcommand/ai", () => ({ askJev: (...args: unknown[]) => askJev(...args) }));

const { ALWAYS_TOOLS, TOOL_GROUPS, routeTurn, toolsForRoute } = await import("./router");

const noul = (value: number) => ({ type: "noul", noul: value });

describe("Jev turn router", () => {
  beforeEach(() => askJev.mockReset());

  it("sends every group at medium effort when Jev is off or fails", async () => {
    askJev.mockResolvedValue(null);
    const route = await routeTurn("How did XAI do?");
    expect(route).toEqual({ effort: "medium", groups: Object.keys(TOOL_GROUPS), activity: null });
  });

  it("keeps the groups Jev thinks are needed and maps the effort", async () => {
    askJev.mockResolvedValue({
      model: "jev-1.14.0",
      ms: 150,
      usage: { input_tokens: 500, output_tokens: 100 },
      answers: { effort: { type: "choice", choice: "deep", confidence: 0.7, probabilities: {} }, track_record: noul(0.94), promos: noul(0.86), sales: noul(0.94), ispy: noul(0.36), publications: noul(0.2), support: noul(0.01) },
    });
    const route = await routeTurn("And which promo drove the most revenue for it?", "How did XAI's closed trades do this year?");
    expect(route.effort).toBe("high");
    expect(route.groups).toEqual(["track_record", "promos", "sales", "ispy"]);
    expect(route.activity?.tool).toBe("jev_router");
    // The follow-up is read with the earlier message.
    expect(String(askJev.mock.calls[0]![0])).toContain("Earlier message: How did XAI's closed trades do this year?");
  });

  it("always sends the Brain tools and list_organizations", () => {
    const tools = toolsForRoute([]);
    for (const name of ALWAYS_TOOLS) expect(tools.has(name)).toBe(true);
    expect(tools.has("sales_report")).toBe(false);
    expect(toolsForRoute(["sales"]).has("sales_report")).toBe(true);
  });
});
