import { renderNote } from "@/features/brain/markdown";
import { followLive, type LiveState } from "@/features/brain-chat/live-bus";
import { mainBrain } from "@/features/main-brain/db";
import { brainStaff } from "@/features/main-brain/staff";

export const dynamic = "force-dynamic";

/** Updates sent at most this often (the answer is re-rendered as HTML each time). */
const PUSH_MS = 120;
/** Without an in-process turn, or to notice Stop, the database is read this often. */
const DB_MS = 700;
/** The longest one stream stays open; the browser reconnects if the answer is still running. */
const MAX_STREAM_MS = 10 * 60_000;

type Row = { id: string; status: string; content: string; error: string | null; activity: unknown };

const payload = (id: string, state: { status: string; text: string; error: string | null; activity: unknown }) => ({
  id,
  status: state.status,
  html: state.text ? renderNote(state.text, () => null).html : "",
  error: state.error,
  activity: Array.isArray(state.activity) ? state.activity : [],
});

/**
 * The answer being written in one BrainChat. With `Accept: text/event-stream` it is a stream of
 * `answer` events (the whole answer so far, as HTML, plus the activity), sent as the answer is
 * written, ending with `done`. Otherwise one JSON snapshot (the fallback the page polls).
 */
export async function GET(request: Request, { params }: { params: Promise<{ chatId: string }> }) {
  const staff = await brainStaff();
  if (!staff) return Response.json({ error: "forbidden" }, { status: 403 });
  const { chatId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(chatId)) return Response.json({ error: "not found" }, { status: 404 });
  const latest = () =>
    mainBrain((tx) =>
      tx.mainBrainChatMessage.findFirst({
        where: { chatId, role: "assistant", chat: { createdById: staff.userId, deletedAt: null } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, content: true, error: true, activity: true },
      }),
    ) as Promise<Row | null>;
  const message = await latest();
  if (!message) return Response.json({ error: "not found" }, { status: 404 });
  const fromRow = (row: Row) => payload(row.id, { status: row.status, text: row.content, error: row.error, activity: row.activity });

  if (!(request.headers.get("accept") ?? "").includes("text/event-stream")) {
    return Response.json(fromRow(message), { headers: { "cache-control": "no-store" } });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let pending: LiveState | null = null;
      let lastSent = "";
      let pushTimer: ReturnType<typeof setTimeout> | null = null;
      const timers: ReturnType<typeof setInterval>[] = [];
      let follow: ReturnType<typeof followLive> = null;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          close();
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        follow?.stop();
        if (pushTimer) clearTimeout(pushTimer);
        for (const timer of timers) clearInterval(timer);
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      const emit = (data: ReturnType<typeof payload>) => {
        const key = `${data.status}|${data.activity.length}|${data.error ?? ""}|${data.html}`;
        if (key !== lastSent) {
          lastSent = key;
          send("answer", data);
        }
        if (data.status !== "RUNNING") {
          send("done", { status: data.status });
          close();
        }
      };
      const flush = () => {
        pushTimer = null;
        if (pending) emit(payload(message.id, pending));
        pending = null;
      };

      emit(fromRow(message));
      if (closed) return;

      // Fast path: the turn runs in this process, so forward each update (throttled) as it is written.
      follow = followLive(message.id, (state) => {
        pending = state;
        if (state.status !== "RUNNING") flush();
        else if (!pushTimer) pushTimer = setTimeout(flush, PUSH_MS);
      });
      if (follow) {
        pending = follow.state;
        flush();
      }

      // The database: the only source without an in-process turn, and how Stop is noticed.
      timers.push(
        setInterval(async () => {
          if (closed) return;
          try {
            const row = await latest();
            if (!row || row.id !== message.id) return close();
            if (!follow || row.status !== "RUNNING") emit(fromRow(row));
          } catch {
            // Try again on the next tick.
          }
        }, DB_MS),
      );
      timers.push(setInterval(() => send("ping", {}), 15_000));
      timers.push(setInterval(close, MAX_STREAM_MS));
      request.signal.addEventListener("abort", close);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}
