import { runStructured, runText, type AiEffort, type AiInput, type AiUsage } from "./index";
import { runChat } from "./chat";
import { streamText } from "./stream";
import { replayable, withAiTestRun, type AiCallRequest } from "./telemetry";

export type AiReplayResult = { model: string; status: "ok" | "failed" | "truncated" | "unavailable"; text: string; reason?: string; usage?: AiUsage; latencyMs: number };

const effortOf = (effort: string | undefined): AiEffort | undefined =>
  effort === "low" || effort === "medium" || effort === "high" || effort === "xhigh" || effort === "max" ? effort : undefined;

/**
 * Sends a recorded request again to `model` (the AI Models test bench). The run is marked as a test of `replayOf`
 * and always uses the model named. Chat turns are re-sent without their tools. Never throws.
 */
export async function replayAiCall(feature: string, request: AiCallRequest, model: string, replayOf?: string, benchId?: string): Promise<AiReplayResult> {
  const started = Date.now();
  if (!replayable(request)) return { model, status: "failed", text: "", reason: "This request had a file or a very long text, so it cannot be sent again.", latencyMs: 0 };
  const input = (request.kind === "text" ? [] : request.input).flatMap((part): AiInput[] => (part.type === "text" ? [{ type: "text", text: part.text }] : []));
  const effort = effortOf(request.effort);
  const common = { model, ...(effort ? { effort } : {}), ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}) };
  const done = (result: { status: AiReplayResult["status"]; text?: string; reason?: string; usage?: AiUsage }): AiReplayResult => ({
    model,
    status: result.status,
    text: result.text ?? "",
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.usage ? { usage: result.usage } : {}),
    latencyMs: Date.now() - started,
  });
  return withAiTestRun(
    feature,
    async () => {
      if (request.kind === "structured") {
        const r = await runStructured<unknown>({ ...common, system: request.system, input, schema: request.schema, ...(request.webSearch ? { webSearch: request.webSearch } : {}) });
        return r.status === "ok" ? done({ status: "ok", text: JSON.stringify(r.data, null, 2), usage: r.usage }) : done({ status: r.status, reason: r.reason, ...(r.status === "failed" && r.usage ? { usage: r.usage } : {}) });
      }
      if (request.kind === "text") {
        const r = await runText({ ...common, system: request.system, prompt: request.prompt });
        return r.status === "ok" ? done({ status: "ok", text: r.text, usage: r.usage }) : done({ status: r.status, reason: r.reason });
      }
      if (request.kind === "stream") {
        const r = await streamText({ ...common, system: request.system, ...(request.context ? { context: request.context } : {}), input });
        return r.status === "unavailable" ? done({ status: "unavailable", reason: r.reason }) : done({ status: r.status, text: r.text, ...(r.status === "ok" ? {} : { reason: r.reason }), ...(r.usage ? { usage: r.usage } : {}) });
      }
      const r = await runChat({ ...common, system: request.system, history: request.history, input, tools: [], ...(request.speed === "fast" ? { speed: "fast" as const } : {}) });
      return r.status === "unavailable" ? done({ status: "unavailable", reason: r.reason }) : done({ status: r.status, text: r.text, ...(r.status === "ok" ? {} : { reason: r.reason }), ...(r.usage ? { usage: r.usage } : {}) });
    },
    replayOf,
    benchId,
  );
}
