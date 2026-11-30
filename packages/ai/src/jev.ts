/**
 * TypeSafe Jev ("System One"): a decision model that never writes text. One request carries the
 * content (`state`) and named questions; each answer is typed and calibrated:
 * - choice: one of up to 255 named options, with a probability for each;
 * - score: a point on an ordered rubric (up to 10 levels), as an expected level;
 * - noul: the probability of yes / true.
 * API: POST {JEV_BASE_URL}/v1/systemone with `Authorization: Bearer <JEV_API_KEY>`
 * (https://api.typesafe.ai/openapi.json). It is fast (~0.2 s) and cheap, so PubCommand uses it as
 * a judge next to Claude: routing BrainChat turns, filtering what chats teach, scoring copy.
 * Every call is optional: on no key, a timeout or an error it returns null and callers use defaults.
 */

export type JevQuestion =
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] }
  | { type: "noul"; instructions: string; criteria?: { true: string; false: string } };

export type JevAnswer =
  | { type: "choice"; choice: string; confidence: number; probabilities: Record<string, number> }
  | { type: "score"; score: number; confidence: number; legend: Record<string, unknown>; probabilities: Record<string, number> }
  | { type: "noul"; noul: number };

export type JevResult<Q extends Record<string, JevQuestion>> = {
  model: string;
  answers: { [K in keyof Q]: Extract<JevAnswer, { type: Q[K]["type"] }> };
  usage: { input_tokens: number; output_tokens: number };
  ms: number;
};

export const JEV_DEFAULT_BASE_URL = "https://api.typesafe.ai";
export const JEV_DEFAULT_MODEL = "jev-latest";

export function jevConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.JEV_API_KEY?.trim());
}

/** Content Jev reads is capped so a long chat never makes a slow or costly call. */
const STATE_MAX_CHARS = 60_000;

/** Ask Jev the questions about `state`. Null when Jev is not set up, slow, or fails. */
export async function askJev<Q extends Record<string, JevQuestion>>(
  state: string | Record<string, unknown>,
  questions: Q,
  options: { timeoutMs?: number; model?: string; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {},
): Promise<JevResult<Q> | null> {
  const env = options.env ?? process.env;
  const key = env.JEV_API_KEY?.trim();
  if (!key) return null;
  const base = (env.JEV_BASE_URL?.trim() || JEV_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const body = {
    model: options.model ?? (env.JEV_MODEL?.trim() || JEV_DEFAULT_MODEL),
    state: typeof state === "string" ? state.slice(0, STATE_MAX_CHARS) : state,
    questions,
  };
  const started = Date.now();
  try {
    const response = await (options.fetchImpl ?? fetch)(`${base}/v1/systemone`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
    });
    if (!response.ok) {
      console.warn("[jev] request failed", response.status, (await response.text().catch(() => "")).slice(0, 300));
      return null;
    }
    const json = (await response.json()) as Omit<JevResult<Q>, "ms">;
    for (const name of Object.keys(questions)) {
      const answer = json.answers?.[name] as JevAnswer | undefined;
      if (!answer || answer.type !== questions[name]!.type) return null;
    }
    return { ...json, ms: Date.now() - started };
  } catch (error) {
    console.warn("[jev] request failed", error instanceof Error ? error.message : error);
    return null;
  }
}
