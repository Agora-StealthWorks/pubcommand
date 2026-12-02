import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { isInFlightBudgetError, retryAfterMs } from "./in-flight";

const apiError = (status: number, message: string, headers: Record<string, string> = {}) =>
  Anthropic.APIError.generate(status, { error: { message } }, message, new Headers(headers));

describe("OpenRouter's in-flight budget (402)", () => {
  it("is told apart from other errors", () => {
    expect(isInFlightBudgetError(apiError(402, "This request would exceed your available credits given your current in-flight requests."))).toBe(true);
    expect(isInFlightBudgetError(apiError(402, "Insufficient credits"))).toBe(false);
    expect(isInFlightBudgetError(apiError(429, "in-flight"))).toBe(false);
    expect(isInFlightBudgetError(new Error("in-flight"))).toBe(false);
  });

  it("waits what Retry-After says, between 15 seconds and 2.5 minutes", () => {
    expect(retryAfterMs(apiError(402, "in-flight", { "retry-after": "120" }))).toBe(120_000);
    expect(retryAfterMs(apiError(402, "in-flight", { "retry-after": "999" }))).toBe(150_000);
    expect(retryAfterMs(apiError(402, "in-flight", { "retry-after": "1" }))).toBe(15_000);
    expect(retryAfterMs(apiError(402, 'in-flight {"headers":{"Retry-After":"90"}}'))).toBe(90_000);
  });
});
