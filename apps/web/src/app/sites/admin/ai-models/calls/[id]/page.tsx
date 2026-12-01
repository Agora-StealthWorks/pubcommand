import type { AiCallRequest } from "@pubcommand/ai";
import Link from "next/link";
import { Flash } from "@/components/ui";
import { runTestBench } from "@/features/ai-models/actions";
import { BenchSubmit } from "@/features/ai-models/bench-submit";
import { loadCall, type CallRow } from "@/features/ai-models/data";
import { featureInfo, MAX_BENCH_MODELS, SUGGESTED_MODELS } from "@/features/ai-models/features";
import { formatCount, formatMs, formatUsd } from "@/features/ai-models/format";
import { ModelOptions } from "@/features/ai-models/model-form";

export const dynamic = "force-dynamic";

function RequestView({ request }: { request: AiCallRequest }) {
  const parts =
    request.kind === "text"
      ? [request.prompt]
      : [
          ...(request.kind === "chat" ? request.history.map((turn) => `${turn.role === "user" ? "Person" : "AI"}: ${turn.content}`) : []),
          ...request.input.map((part) => (part.type === "text" ? part.text : `[${part.kind === "pdf" ? "PDF" : "image"}, ${formatCount(part.bytes)} bytes, not kept]`)),
        ];
  return (
    <div className="space-y-2 text-sm">
      <details>
        <summary className="cursor-pointer text-xs font-medium text-accent">Instructions to the AI ›</summary>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3 text-xs">{request.system}</pre>
      </details>
      {request.kind === "structured" ? (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-accent">Answer format ›</summary>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3 text-xs">{JSON.stringify(request.schema, null, 2)}</pre>
        </details>
      ) : null}
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3 text-xs">{parts.join("\n\n---\n\n") || "(empty)"}</pre>
      {request.kind === "chat" && request.tools.length ? <p className="text-xs text-muted">The original turn could use {request.tools.length} tools. A test re-sends the conversation without them.</p> : null}
    </div>
  );
}

function Result({ title, row, output }: { title: string; row: CallRow; output: string | null }) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-line bg-white p-3">
      <header className="mb-2">
        <p className="text-xs font-medium text-muted">{title}</p>
        <p className="break-all font-mono text-sm font-semibold">{row.model}</p>
        <p className="mt-1 text-xs tabular-nums text-muted">
          {formatMs(row.latencyMs)} · {formatUsd(row.costUsd)} · {formatCount(row.inputTokens)} in / {formatCount(row.outputTokens)} out
          {row.cacheReadTokens ? ` (${formatCount(row.cacheReadTokens)} cached)` : ""}
        </p>
        {row.status !== "ok" ? <p className="mt-1 text-xs text-[#912018]">{row.error ?? row.status}</p> : null}
      </header>
      <pre className="max-h-[32rem] min-h-24 flex-1 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3 text-xs">{output ?? "(no answer kept)"}</pre>
    </article>
  );
}

export default async function AiCallPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const call = await loadCall(id);
  if (!call) return <p className="text-sm text-muted">This request is not recorded (or was removed after 180 days).</p>;
  const info = featureInfo(call.feature);
  const defaults = [...new Set([call.model.replace(/^anthropic\//, "").replace(/\.(\d+)$/, "-$1"), ...SUGGESTED_MODELS])].slice(0, MAX_BENCH_MODELS);

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />
      <p className="text-sm">
        <Link href={`/ai-models/${encodeURIComponent(call.feature)}`} className="text-accent hover:underline">
          ‹ {info.label}
        </Link>
      </p>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-sm font-semibold">
          Request from {call.createdAt.toISOString().slice(0, 19).replace("T", " ")} UTC {call.lane === "background" ? "(automatic job)" : ""}
        </h2>
        <p className="mb-3 text-xs text-muted">
          {call.overridden ? `Model changed on AI Models (default: ${call.requestedModel}). ` : ""}
          {call.testRun ? "This is a test-bench run." : ""}
        </p>
        {call.request ? (
          <RequestView request={call.request} />
        ) : (
          <p className="text-sm text-muted">
            {info.noCopy ? "Only the numbers are kept for this feature: its requests hold people's contact details." : "The request is no longer kept (requests are kept for 30 days)."}
          </p>
        )}
      </section>

      <section id="bench" className="space-y-3">
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="text-sm font-semibold">Test bench</h2>
          {call.canReplay && !call.testRun ? (
            <form action={runTestBench} className="mt-2 space-y-2">
              <p className="text-xs text-muted">
                Send this exact request to up to {MAX_BENCH_MODELS} models and compare answers, time and cost with the original. Nothing in the app changes. Each model
                costs about what the original did.
              </p>
              <input type="hidden" name="callId" value={call.id} />
              <ModelOptions id="bench-models" extra={[call.model]} />
              <p className="text-xs font-medium text-ink">Models to try</p>
              <div className="flex flex-wrap gap-2">
                {defaults.map((model, i) => (
                  <input key={i} name="model" defaultValue={model} list="bench-models" aria-label={`Model ${i + 1}`} className="w-56 max-w-full rounded-md border border-line px-2 py-1 font-mono text-xs" />
                ))}
              </div>
              <BenchSubmit />
            </form>
          ) : (
            <p className="mt-1 text-sm text-muted">
              {call.testRun ? "This is already a test run." : "This request cannot be sent again: it had a file (PDF or image) or a very long text, or it is older than 30 days."}
            </p>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Result title="Original" row={call} output={call.output} />
          {call.tests.map((test) => (
            <Result key={test.id} title={`Test, ${test.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC`} row={test} output={test.output} />
          ))}
        </div>
      </section>
    </div>
  );
}
