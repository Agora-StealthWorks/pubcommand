import Anthropic from "@anthropic-ai/sdk";
import { IN_FLIGHT_MESSAGE, isInFlightBudgetError } from "./in-flight";
import { aiInputBlock, schemaProblem, type AiEffort, type AiInput, type AiUsage } from "./index";
import { aiClient, aiKeyName, aiProvider, aiUnavailableReason, currentLane, providerExtras, providerModel, trackCost } from "./provider";
import { currentFeature, logAiCall, runWithModelChoice, snapshotInput } from "./telemetry";
import { strictSafeSchema } from "./strict-schema";

/**
 * A chat turn where Claude may call the caller's tools (search a knowledge base,
 * read a note, save a note) before it answers. The loop runs here; the caller
 * supplies the tools. Text streams out through `onText`. Never throws.
 */

export type ChatTool = {
  name: string;
  description: string;
  /** JSON Schema for the input: objects need additionalProperties: false and every property in required. */
  inputSchema: Record<string, unknown>;
  /** Runs the tool. Return text for the model; throw (or return { error }) for a failure it should see. */
  run: (input: Record<string, unknown>) => Promise<string | { error: string }>;
  /**
   * Strict tool use (default true) guarantees inputs match the schema, but the API limits how many
   * strict tools and nullable properties one request may carry. Large shared tool sets turn it off;
   * their inputs are still checked against the schema here before they run.
   */
  strict?: boolean;
};

/** One earlier turn, as plain text (tool calls of earlier turns are not replayed). */
export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatActivity = { tool: string; input: Record<string, unknown>; ok: boolean; result: string };

export type ChatRequest = {
  /** Stable instructions. Cached. */
  system: string;
  history: readonly ChatTurn[];
  /** The new user turn (text, plus PDFs read directly). */
  input: readonly AiInput[];
  tools: readonly ChatTool[];
  effort?: AiEffort;
  /** "fast": fast mode (same model, up to 2.5x faster output, premium price). Falls back to standard on a fast-mode rate limit. */
  speed?: "fast" | "standard";
  maxTokens?: number;
  /** Most model calls in one turn (each tool round is one). */
  maxSteps?: number;
  model?: string;
  /** Which feature is asking (for the console's AI Models page). */
  feature?: string;
  /** The answer text so far. Calls never overlap; errors it throws are ignored. */
  onText?: (text: string) => void | Promise<void>;
  /** Called after each tool runs. */
  onActivity?: (activity: ChatActivity) => void | Promise<void>;
};

export type ChatResult =
  | { status: "ok"; text: string; usage: AiUsage; activity: ChatActivity[] }
  | { status: "unavailable"; reason: string }
  | { status: "failed"; reason: string; text: string; usage?: AiUsage; activity: ChatActivity[] };

const DEFAULT_CHAT_MODEL = "claude-opus-5-5";
/** Longest tool result handed back to the model, in characters. */
const TOOL_RESULT_MAX = 60_000;

function readable(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return `The AI key was rejected. Check ${aiKeyName()} in Railway.`;
  if (error instanceof Anthropic.RateLimitError) return "The AI is busy (rate limited). Try again in a minute.";
  if (error instanceof Anthropic.BadRequestError) return `The AI rejected the request: ${error.message}`;
  if (isInFlightBudgetError(error)) return IN_FLIGHT_MESSAGE;
  if (error instanceof Anthropic.APIError) return `AI error ${error.status ?? ""}: ${error.message}`.replace(/\s+/g, " ").trim();
  return error instanceof Error ? error.message : "Unknown AI error.";
}

function userContent(input: readonly AiInput[]): Anthropic.Beta.BetaContentBlockParam[] {
  // Documents go before the text that talks about them.
  const docs = input.flatMap((part) => (part.type === "pdf" || part.type === "image" ? [aiInputBlock(part)] : []));
  const texts = input.flatMap((part) => (part.type === "text" && part.text.trim() ? [{ type: "text" as const, text: part.text }] : []));
  return [...docs, ...(texts.length ? texts : [{ type: "text" as const, text: "(no message)" }])];
}

/** Earlier turns as alternating messages (merging same-role neighbours). */
export function historyMessages(history: readonly ChatTurn[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (const turn of history) {
    const text = turn.content.trim();
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.role === turn.role && typeof last.content === "string") last.content = `${last.content}\n\n${text}`;
    else out.push({ role: turn.role, content: text });
  }
  // The conversation must start with the user.
  while (out[0] && out[0].role !== "user") out.shift();
  return out;
}

export async function runChat(request: ChatRequest): Promise<ChatResult> {
  const unavailable = aiUnavailableReason();
  if (unavailable) return { status: "unavailable", reason: unavailable };
  const feature = currentFeature(request.feature);
  return runWithModelChoice(
    feature,
    request.model,
    DEFAULT_CHAT_MODEL,
    (model) => chatTurn({ ...request, model }),
    (choice, started, result) =>
      logAiCall({
        feature,
        choice,
        started,
        provider: aiProvider(),
        lane: currentLane(),
        request: {
          kind: "chat",
          system: request.system,
          history: request.history.filter((turn) => turn.content.trim()).map((turn) => ({ role: turn.role, content: turn.content })),
          input: snapshotInput(request.input),
          ...(request.effort ? { effort: request.effort } : {}),
          ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}),
          tools: request.tools.map((tool) => tool.name),
          ...(request.speed === "fast" ? { speed: "fast" as const } : {}),
        },
        status: result.status === "ok" ? "ok" : result.status === "unavailable" ? "unavailable" : "failed",
        ...(result.status === "ok" ? {} : { error: result.reason }),
        ...(result.status !== "unavailable" && result.usage ? { usage: result.usage } : {}),
        output: result.status === "unavailable" ? null : result.text,
      }),
    (result) => result.status !== "unavailable" && !result.text,
  );
}

async function chatTurn(request: ChatRequest): Promise<ChatResult> {
  const activity: ChatActivity[] = [];
  const usage: AiUsage = { model: request.model ?? DEFAULT_CHAT_MODEL, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
  let text = "";
  let busy = false;
  let pending = false;
  const report = async () => {
    if (!request.onText) return;
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    try {
      do {
        pending = false;
        await request.onText(text);
      } while (pending);
    } catch {
      // A progress handler must never break the turn.
    } finally {
      busy = false;
    }
  };
  const byName = new Map(request.tools.map((tool) => [tool.name, tool]));
  const tools: Anthropic.Beta.BetaToolUnion[] = request.tools.map((tool, index) => ({
    name: tool.name,
    description: tool.description,
    // Strict mode rejects value limits (minimum, maxLength…); they move into descriptions.
    input_schema: strictSafeSchema(tool.inputSchema) as Anthropic.Beta.BetaTool.InputSchema,
    strict: tool.strict ?? true,
    // Large inputs (a whole note to save) stream as they are written; inputs are checked below.
    eager_input_streaming: true,
    // Cache the tool list with the system prompt.
    ...(index === request.tools.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));
  const messages: Anthropic.Beta.BetaMessageParam[] = [...historyMessages(request.history), { role: "user", content: userContent(request.input) }];
  if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: "(conversation start)" });
  try {
    let fast = request.speed === "fast";
    for (let step = 0; step < (request.maxSteps ?? 12); step += 1) {
      const params: Anthropic.Beta.MessageCreateParamsStreaming = {
        stream: true,
        model: providerModel(request.model ?? DEFAULT_CHAT_MODEL),
        max_tokens: request.maxTokens ?? 32000,
        ...providerExtras(),
        system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
        output_config: { effort: request.effort ?? "medium" },
        // Cache the conversation so far for the next tool round and the next turn.
        cache_control: { type: "ephemeral" },
        // No tools (a test-bench replay): leave the field out, some providers refuse an empty list.
        ...(tools.length ? { tools } : {}),
        messages,
        ...(fast ? { speed: "fast" as const } : {}),
      };
      const before = text;
      let message: Anthropic.Beta.BetaMessage;
      let stepCost: number | undefined;
      try {
        const stream = aiClient().beta.messages.stream(params);
        const cost = trackCost(stream);
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            text += event.delta.text;
            void report();
          }
        }
        message = await stream.finalMessage();
        stepCost = cost();
      } catch (error) {
        // Fast mode has its own rate limit: carry on at standard speed (only if nothing was written yet).
        if (fast && error instanceof Anthropic.RateLimitError && text === before) {
          fast = false;
          step -= 1;
          continue;
        }
        throw error;
      }
      usage.model = message.model;
      usage.inputTokens += message.usage.input_tokens;
      usage.outputTokens += message.usage.output_tokens;
      usage.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
      if (stepCost !== undefined) usage.costUsd = (usage.costUsd ?? 0) + stepCost;
      if (message.stop_reason === "refusal") return { status: "failed", reason: "The AI declined this request.", text, usage, activity };
      if (message.stop_reason === "max_tokens") return { status: "failed", reason: "The answer ran out of room. Ask for a shorter answer or split the question.", text, usage, activity };
      messages.push({ role: "assistant", content: message.content });
      if (message.stop_reason === "pause_turn") continue;
      const calls = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use");
      if (message.stop_reason !== "tool_use" || calls.length === 0) {
        await report();
        return { status: "ok", text: text.trim(), usage, activity };
      }
      // Keep a paragraph break between what was said before and after the tools.
      if (text !== before && !text.endsWith("\n\n")) text += "\n\n";
      const results = await Promise.all(
        calls.map(async (call): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
          const tool = byName.get(call.name);
          const input = (call.input && typeof call.input === "object" ? call.input : {}) as Record<string, unknown>;
          const problem = tool ? schemaProblem(input, tool.inputSchema, "input") : `There is no tool called ${call.name}.`;
          let ok = false;
          let output: string;
          if (problem) output = `INVALID_INPUT: ${problem}. Call the tool again with complete, valid input.`;
          else {
            try {
              const result = await tool!.run(input);
              if (typeof result === "string") {
                ok = true;
                output = result;
              } else output = result.error;
            } catch (error) {
              output = error instanceof Error ? error.message : "The tool failed.";
            }
          }
          const clipped = output.length > TOOL_RESULT_MAX ? `${output.slice(0, TOOL_RESULT_MAX)}\n…(cut at ${TOOL_RESULT_MAX} characters)` : output;
          const entry: ChatActivity = { tool: call.name, input, ok, result: clipped.slice(0, 400) };
          activity.push(entry);
          try {
            await request.onActivity?.(entry);
          } catch {
            // ignore
          }
          return { type: "tool_result", tool_use_id: call.id, content: clipped, ...(ok ? {} : { is_error: true }) };
        }),
      );
      messages.push({ role: "user", content: results });
    }
    return { status: "failed", reason: "The answer took too many steps. Ask a narrower question.", text, usage, activity };
  } catch (error) {
    return { status: "failed", reason: readable(error), text, usage, activity };
  }
}
