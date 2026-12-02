import Anthropic from "@anthropic-ai/sdk";

/**
 * OpenRouter's "in-flight budget" (402, reason in_flight_budget_exhausted): the account's credit, counting requests
 * still running, would be exceeded. It clears as those finish. Background jobs wait (Retry-After, capped) and try
 * again; people in the app get a plain message.
 */
export function isInFlightBudgetError(error: unknown): error is InstanceType<typeof Anthropic.APIError> {
  return error instanceof Anthropic.APIError && error.status === 402 && /in.flight/i.test(error.message);
}
export const IN_FLIGHT_MESSAGE = "The AI account's spending limit is in use by other requests right now. Try again in a couple of minutes (adding credits in OpenRouter raises the limit).";
export const IN_FLIGHT_RETRIES = 3;
export const retryAfterMs = (error: InstanceType<typeof Anthropic.APIError>) => {
  const raw = Number(error.headers?.get?.("retry-after") ?? /Retry-After\\?"\s*:\s*\\?"?(\d+)/i.exec(error.message)?.[1] ?? 60);
  return Math.min(Math.max(Number.isFinite(raw) ? raw : 60, 15), 150) * 1000;
};

