import { describe, expect, it, vi } from "vitest";

let row = { id: "m1", status: "RUNNING", content: "", error: null as string | null, activity: [] as unknown[] };
vi.mock("@/features/main-brain/staff", () => ({ brainStaff: async () => ({ userId: "u", email: "e", role: "SUPER_ADMIN" }) }));
vi.mock("@/features/main-brain/db", () => ({ mainBrain: async () => ({ ...row }) }));
vi.mock("@/features/brain/markdown", () => ({ renderNote: (text: string) => ({ html: `<p>${text}</p>` }) }));

const { GET } = await import("@/app/sites/admin/brain/chat/[chatId]/live/route");
const { publishLive } = await import("@/features/brain-chat/live-bus");
const CHAT = "11111111-1111-4111-8111-111111111111";

async function readEvents(response: Response): Promise<{ event: string; data: Record<string, unknown> }[]> {
  const text = await response.text();
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const event = /^event: (.+)$/m.exec(block)![1]!;
      return { event, data: JSON.parse(/^data: (.+)$/m.exec(block)![1]!) as Record<string, unknown> };
    });
}

describe("BrainChat live route", () => {
  it("returns one JSON snapshot without an event-stream Accept header", async () => {
    row = { ...row, status: "DONE", content: "Hi" };
    const response = await GET(new Request("http://x/live"), { params: Promise.resolve({ chatId: CHAT }) });
    expect(await response.json()).toMatchObject({ id: "m1", status: "DONE", html: "<p>Hi</p>" });
  });

  it("streams in-process updates as they are written and ends with done", async () => {
    row = { id: "m1", status: "RUNNING", content: "", error: null, activity: [] };
    publishLive("m1", { status: "RUNNING", text: "" });
    const response = await GET(new Request("http://x/live", { headers: { accept: "text/event-stream" } }), { params: Promise.resolve({ chatId: CHAT }) });
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    publishLive("m1", { text: "Hel" });
    await new Promise((r) => setTimeout(r, 200));
    publishLive("m1", { status: "DONE", text: "Hello" });
    const events = await readEvents(response);
    const htmls = events.filter((e) => e.event === "answer").map((e) => e.data.html);
    expect(htmls).toContain("<p>Hel</p>");
    expect(htmls.at(-1)).toBe("<p>Hello</p>");
    expect(events.at(-1)).toEqual({ event: "done", data: { status: "DONE" } });
  });

  it("ends at once when the answer is already finished", async () => {
    row = { id: "m2", status: "FAILED", content: "", error: "Stopped.", activity: [] };
    const response = await GET(new Request("http://x/live", { headers: { accept: "text/event-stream" } }), { params: Promise.resolve({ chatId: CHAT }) });
    const events = await readEvents(response);
    expect(events.map((e) => e.event)).toEqual(["answer", "done"]);
    expect(events[0]!.data.error).toBe("Stopped.");
  });

  it("ends with done when Stop marks the answer failed while the turn still runs", async () => {
    row = { id: "m3", status: "RUNNING", content: "", error: null, activity: [] };
    publishLive("m3", { status: "RUNNING", text: "Wor" });
    const response = await GET(new Request("http://x/live", { headers: { accept: "text/event-stream" } }), { params: Promise.resolve({ chatId: CHAT }) });
    row = { ...row, status: "FAILED", error: "Stopped." };
    const events = await readEvents(response);
    expect(events.at(-1)).toEqual({ event: "done", data: { status: "FAILED" } });
  });

  it("tells the page to refresh when a newer answer replaces this one", async () => {
    row = { id: "m4", status: "RUNNING", content: "", error: null, activity: [] };
    const response = await GET(new Request("http://x/live", { headers: { accept: "text/event-stream" } }), { params: Promise.resolve({ chatId: CHAT }) });
    row = { id: "m5", status: "RUNNING", content: "", error: null, activity: [] };
    const events = await readEvents(response);
    expect(events.at(-1)).toEqual({ event: "done", data: { status: "REPLACED" } });
  });

  it("stops reading when the browser goes away", async () => {
    row = { id: "m6", status: "RUNNING", content: "", error: null, activity: [] };
    const abort = new AbortController();
    const response = await GET(new Request("http://x/live", { headers: { accept: "text/event-stream" }, signal: abort.signal }), { params: Promise.resolve({ chatId: CHAT }) });
    abort.abort();
    const events = await readEvents(response);
    expect(events.map((e) => e.event)).toEqual(["answer"]);
  });
});
