import { beforeEach, describe, expect, it, vi } from "vitest";

/** classifyBucket: Jev decides front-end or back-end only when it is confident; Jev itself is mocked. */
const askJev = vi.fn();
vi.mock("@pubcommand/ai", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), askJev: (...a: unknown[]) => askJev(...a) }));
const { BUCKET_MIN_CONFIDENCE, bucketExcerpt, classifyBucket } = await import("./classify");

const answer = (choice: string, confidence: number) => ({ model: "jev", answers: { bucket: { type: "choice", choice, confidence, probabilities: {} } }, usage: { input_tokens: 1, output_tokens: 1 }, ms: 1 });

beforeEach(() => askJev.mockReset());

describe("classifyBucket", () => {
  it("returns Jev's bucket at or above the threshold", async () => {
    askJev.mockResolvedValueOnce(answer("back_end", 0.93));
    expect(await classifyBucket("Upgrade to the Lifetime Alliance today.")).toEqual({ bucket: "back_end", confidence: 0.93 });
    askJev.mockResolvedValueOnce(answer("front_end", BUCKET_MIN_CONFIDENCE));
    expect(await classifyBucket("Try it for $49.")).toEqual({ bucket: "front_end", confidence: BUCKET_MIN_CONFIDENCE });
    const [, questions] = askJev.mock.calls[0]!;
    expect(Object.keys((questions as { bucket: { criteria: object } }).bucket.criteria)).toEqual(["front_end", "back_end"]);
  });

  it("returns null below the threshold, on an unknown choice, or when Jev is unavailable", async () => {
    askJev.mockResolvedValueOnce(answer("front_end", 0.79));
    expect(await classifyBucket("Some copy")).toBeNull();
    askJev.mockResolvedValueOnce(answer("maybe", 0.99));
    expect(await classifyBucket("Some copy")).toBeNull();
    askJev.mockResolvedValueOnce(null);
    expect(await classifyBucket("Some copy")).toBeNull();
    expect(await classifyBucket("   ")).toBeNull();
    expect(askJev).toHaveBeenCalledTimes(3);
  });

  it("reads the opening ~2,000 words and the close ~800 words", () => {
    const words = Array.from({ length: 5000 }, (_, i) => `w${i}`);
    const excerpt = bucketExcerpt(words.join(" "));
    expect(excerpt.startsWith("w0 w1")).toBe(true);
    expect(excerpt).toContain("w1999");
    expect(excerpt).not.toContain("w2000 ");
    expect(excerpt).not.toContain("w4199 ");
    expect(excerpt).toContain("w4200");
    expect(excerpt.endsWith("w4999")).toBe(true);
    expect(bucketExcerpt("short  copy")).toBe("short copy");
  });
});
