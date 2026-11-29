import { describe, expect, it } from "vitest";
import { askJev } from "./jev";

const questions = {
  effort: { type: "choice", instructions: "How much work?", criteria: { quick: "Thanks", normal: "A lookup", deep: "Analysis" } },
  sales: { type: "noul", instructions: "Needs sales figures?" },
} as const;

const reply = { model: "jev-1.14.0", answers: { effort: { type: "choice", choice: "quick", confidence: 0.9, probabilities: { quick: 0.95, normal: 0.04, deep: 0.01 } }, sales: { type: "noul", noul: 0.02 } }, usage: { input_tokens: 80, output_tokens: 10 } };

describe("askJev", () => {
  it("returns null without a key (callers use defaults)", async () => {
    expect(await askJev("hi", questions, { env: {} })).toBeNull();
  });

  it("posts state and questions with the key, and returns typed answers", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await askJev("Thanks!", questions, { env: { JEV_API_KEY: "k" }, fetchImpl });
    expect(sent!.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect((sent!.init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(String(sent!.init.body))).toMatchObject({ model: "jev-latest", state: "Thanks!", questions });
    expect(result?.answers.effort.choice).toBe("quick");
    expect(result?.answers.sales.noul).toBe(0.02);
  });

  it("returns null on an error status or a missing answer", async () => {
    const bad = (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch;
    expect(await askJev("x", questions, { env: { JEV_API_KEY: "k" }, fetchImpl: bad })).toBeNull();
    const partial = (async () => new Response(JSON.stringify({ ...reply, answers: { effort: reply.answers.effort } }), { status: 200 })) as unknown as typeof fetch;
    expect(await askJev("x", questions, { env: { JEV_API_KEY: "k" }, fetchImpl: partial })).toBeNull();
  });
});
