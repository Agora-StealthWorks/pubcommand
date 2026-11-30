import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const runStructured = vi.fn();
const askJev = vi.fn();
vi.mock("@pubcommand/ai", () => ({ runStructured: (...a: unknown[]) => runStructured(...a), askJev: (...a: unknown[]) => askJev(...a) }));

const { mainBrain } = await import("../main-brain/db");
const { learnFromChats } = await import("./learn");
const { learningKey } = await import("../../../../../modules/knowledge/brain-chat-learn");

const TITLE = "Test learning: Nate Bear NVDA close date";
const KEY = learningKey(TITLE, "finance");
const old = new Date(Date.now() - 2 * 60 * 60_000);
const correction = (body: string) => ({ status: "ok", data: { learnings: [{ kind: "correction", title: TITLE, body, niche: "finance", confidence: 0.9, source: "staff", existing_note_id: null }] }, usage: {} });

async function makeChat(feedback: number | null, note: string | null) {
  return mainBrain(async (tx) => {
    const chat = await tx.mainBrainChat.create({ data: { title: "learn test" } });
    await tx.mainBrainChatMessage.create({ data: { chatId: chat.id, role: "user", content: "When did Nate Bear close NVDA?", createdAt: new Date(old.getTime() - 1000) } });
    const answer = await tx.mainBrainChatMessage.create({
      data: { chatId: chat.id, role: "assistant", content: "He closed it in April.", status: "DONE", createdAt: old, feedback, feedbackNote: note, activity: [{ tool: "ticker_lookup", input: { symbol: "NVDA" }, ok: true, result: "" }] },
    });
    return { chatId: chat.id, answerId: answer.id };
  });
}
const note = () => mainBrain((tx) => tx.mainBrainNote.findUnique({ where: { key: KEY } }));
const cleanup = () =>
  mainBrain(async (tx) => {
    await tx.mainBrainNote.deleteMany({ where: { key: KEY } });
    await tx.mainBrainChat.deleteMany({ where: { title: "learn test" } });
  });

describe("brain.chat-learn (database)", () => {
  beforeEach(async () => {
    runStructured.mockReset();
    askJev.mockReset();
    await cleanup();
    // Only this test's answers should be unread.
    await mainBrain((tx) => tx.mainBrainChatMessage.updateMany({ where: { learnedAt: null }, data: { learnedAt: new Date() } }));
  });
  afterAll(cleanup);

  it("saves a staff correction as an unreviewed note, appends new updates once, and never touches an edited or pushed note", async () => {
    runStructured.mockResolvedValue(correction("Nate Bear closed NVDA in March 2026, not April."));
    const first = await makeChat(-1, "It was March.");
    expect(await learnFromChats()).toMatchObject({ read: 1, notesCreated: 1 });
    expect(askJev).not.toHaveBeenCalled(); // a thumbs down skips the filter
    const prompt = String((runStructured.mock.calls[0]![0] as { input: { text: string }[] }).input[0]!.text);
    expect(prompt).toContain("Their correction: It was March.");
    expect(prompt).toContain('ticker_lookup {"symbol":"NVDA"}');
    expect(await note()).toMatchObject({ folder: "BrainChat learnings/Corrections", source: "brainchat-learn", niche: "finance" });
    expect((await note())!.body).toContain(`/brain/chat/${first.chatId}`);

    // The same correction again: nothing new to append.
    await makeChat(-1, "It was March.");
    expect(await learnFromChats()).toMatchObject({ notesUpdated: 0, notesCreated: 0 });

    // Something new on the topic: appended once.
    runStructured.mockResolvedValue(correction("He re-entered NVDA in May 2026 at $140."));
    await makeChat(-1, "He re-entered in May.");
    expect(await learnFromChats()).toMatchObject({ notesUpdated: 1 });
    expect((await note())!.body).toContain("## Update");

    // Pushed to brands: left alone. Edited by staff: left alone.
    runStructured.mockResolvedValue(correction("Yet another detail about the NVDA trade."));
    await mainBrain((tx) => tx.mainBrainNote.update({ where: { key: KEY }, data: { pushScope: "ALL" } }));
    await makeChat(-1, "detail");
    expect(await learnFromChats()).toMatchObject({ notesUpdated: 0 });
    await mainBrain((tx) => tx.mainBrainNote.update({ where: { key: KEY }, data: { pushScope: "NONE", editedAt: new Date(), body: "Staff wrote this." } }));
    await makeChat(-1, "detail");
    await learnFromChats();
    expect((await note())!.body).toBe("Staff wrote this.");
  });

  it("skips an exchange Jev says has nothing worth keeping, without calling Claude", async () => {
    askJev.mockResolvedValue({ answers: { durable: { type: "noul", noul: 0.05 } } });
    await makeChat(null, null);
    expect(await learnFromChats()).toMatchObject({ skipped: 1, read: 0 });
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("gives an answer back after a failure and gives up after three, so it never blocks the queue", async () => {
    runStructured.mockResolvedValue({ status: "failed", reason: "boom" });
    const { answerId } = await makeChat(-1, "x");
    expect(await learnFromChats()).toMatchObject({ failed: 1, gaveUp: 0 });
    await learnFromChats();
    expect(await learnFromChats()).toMatchObject({ failed: 1, gaveUp: 1 });
    const row = await mainBrain((tx) => tx.mainBrainChatMessage.findUnique({ where: { id: answerId } }));
    expect(row).toMatchObject({ learnAttempts: 3 });
    expect(row!.learnedAt).not.toBeNull();
    expect(await learnFromChats()).toMatchObject({ failed: 0 });
  });
});
