import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const runStructured = vi.fn();
vi.mock("@pubcommand/ai", () => ({ runStructured: (...a: unknown[]) => runStructured(...a) }));

const { mainBrain } = await import("./db");
const { addBooks, learnNextBook, relearnBook, removeBook } = await import("./books");
const { BOOK_SOURCE, sectionKey, summaryKey } = await import("../../../../../modules/knowledge/books");

/** Answers by prompt: the book's metadata, a lesson per section, then the summary. */
function aiAnswers() {
  runStructured.mockImplementation(async (req: { system: string; input: { type: string; text?: string }[] }) => {
    if (req.system.includes("first pages")) return { status: "ok", data: { title: "Test Book of Copy", author: "Ann Writer", category: "Copywriting", niche: "general" }, usage: {} };
    if (req.system.includes("one section")) {
      const label = req.input[0]?.text ?? "";
      const n = /Section (\d+)/.exec(label)?.[1] ?? "?";
      return { status: "ok", data: { skip: false, title: `Lesson ${n}`, lesson: `What section ${n} teaches about headlines. `.repeat(5), techniques: [`Technique ${n}`] }, usage: {} };
    }
    return { status: "ok", data: { summary: "The book in short: write clear headlines.", frameworks: "1. Know the reader\n2. Write the headline" }, usage: {} };
  });
}

const notesOf = (bookId: string) => mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { startsWith: `${BOOK_SOURCE}:${bookId}:` } }, orderBy: { key: "asc" } }));
const cleanup = () =>
  mainBrain(async (tx) => {
    await tx.mainBrainNote.deleteMany({ where: { source: BOOK_SOURCE } });
    await tx.mainBrainBook.deleteMany({});
  });

describe("Book Library (database)", () => {
  beforeEach(async () => {
    runStructured.mockReset();
    await cleanup();
  });
  afterAll(cleanup);

  it("reads a text book: a lesson per section, then the summary and frameworks, filed under Library/<author>/<title>", async () => {
    aiAnswers();
    const paragraph = "Write headlines that promise one clear benefit. ".repeat(40);
    const text = Array.from({ length: 60 }, () => paragraph).join("\n\n"); // ~118k chars → 3 sections
    const { added } = await addBooks([{ name: "test_book.txt", data: new Uint8Array(Buffer.from(text)) }, { name: "virus.exe", data: new Uint8Array(Buffer.from("x")) }], "00000000-0000-4000-8000-000000000001").then((r) => {
      expect(r.refused).toHaveLength(1);
      return r;
    });
    expect(added).toBe(1);
    const report = await learnNextBook();
    expect(report.status).toBe("DONE");
    const book = await mainBrain((tx) => tx.mainBrainBook.findFirstOrThrow({}));
    expect(book).toMatchObject({ status: "DONE", title: "Test Book of Copy", author: "Ann Writer", sectionsDone: 3, sectionsTotal: 3 });
    const notes = await notesOf(book.id);
    expect(notes.map((n) => n.key)).toEqual(expect.arrayContaining([sectionKey(book.id, 0), sectionKey(book.id, 2), summaryKey(book.id)]));
    expect(notes).toHaveLength(5);
    expect(new Set(notes.map((n) => n.folder))).toEqual(new Set(["Library/Ann Writer/Test Book of Copy"]));
    expect(notes.find((n) => n.key === sectionKey(book.id, 0))!.body).toContain("**Techniques:** Technique 1");

    // Learn again: notes are updated in place, a note staff edited is kept.
    await mainBrain((tx) => tx.mainBrainNote.update({ where: { key: summaryKey(book.id) }, data: { editedAt: new Date(), body: "Staff summary." } }));
    expect(await relearnBook(book.id, "00000000-0000-4000-8000-000000000001")).toBe(true);
    expect((await learnNextBook()).status).toBe("DONE");
    expect(await notesOf(book.id)).toHaveLength(5);
    expect((await mainBrain((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key: summaryKey(book.id) } }))).body).toBe("Staff summary.");

    // Remove: the file goes, unedited notes are archived, the edited one stays.
    expect(await removeBook(book.id, "00000000-0000-4000-8000-000000000001")).toBe(true);
    const after = await notesOf(book.id);
    expect(after.filter((n) => n.deletedAt === null).map((n) => n.key)).toEqual([summaryKey(book.id)]);
  });

  it("reads a scanned PDF as page images, a part at a time", async () => {
    aiAnswers();
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 45; i += 1) pdf.addPage([300, 400]); // no text: a "scanned" book of 45 pages
    await addBooks([{ name: "scanned.pdf", data: new Uint8Array(await pdf.save()) }], "00000000-0000-4000-8000-000000000001");
    expect((await learnNextBook()).status).toBe("DONE");
    const book = await mainBrain((tx) => tx.mainBrainBook.findFirstOrThrow({}));
    expect(book).toMatchObject({ scanned: true, sectionsTotal: 2 });
    const pdfInputs = runStructured.mock.calls.map((c) => (c[0] as { input: { type: string }[] }).input).filter((input) => input.some((p) => p.type === "pdf"));
    expect(pdfInputs.length).toBeGreaterThanOrEqual(2);
  });

  it("gives up on a book after three failed runs", async () => {
    runStructured.mockResolvedValue({ status: "failed", reason: "boom" });
    await addBooks([{ name: "short.txt", data: new Uint8Array(Buffer.from("Headlines matter. ".repeat(500))) }], "00000000-0000-4000-8000-000000000001");
    for (let i = 0; i < 3; i += 1) await learnNextBook();
    const book = await mainBrain((tx) => tx.mainBrainBook.findFirstOrThrow({}));
    expect(book).toMatchObject({ status: "FAILED", attempts: 3 });
    expect((await learnNextBook()).status).toBe("idle");
  });

  it("stops at once when the book is removed partway, leaving no live notes", async () => {
    aiAnswers();
    const base = runStructured.getMockImplementation()!;
    const text = Array.from({ length: 60 }, () => "Write headlines that promise one clear benefit. ".repeat(40)).join("\n\n");
    await addBooks([{ name: "removed.txt", data: new Uint8Array(Buffer.from(text)) }], "00000000-0000-4000-8000-000000000001");
    const book = await mainBrain((tx) => tx.mainBrainBook.findFirstOrThrow({ select: { id: true } }));
    runStructured.mockImplementation(async (req: { system: string; input: { text?: string }[] }) => {
      // Staff remove the book while section 2 is being read.
      if (req.system.includes("one section") && /Section 2 /.test(req.input[0]?.text ?? "")) await removeBook(book.id, "00000000-0000-4000-8000-000000000001");
      return base(req);
    });
    expect((await learnNextBook()).status).toBe("stopped");
    const live = (await notesOf(book.id)).filter((n) => n.deletedAt === null);
    expect(live).toEqual([]);
    expect(await mainBrain((tx) => tx.mainBrainBook.findUniqueOrThrow({ where: { id: book.id }, select: { status: true } }))).toEqual({ status: "FAILED" });
  });

  it("a Re-learn partway stops the old run and starts over cleanly", async () => {
    aiAnswers();
    const base = runStructured.getMockImplementation()!;
    const text = Array.from({ length: 60 }, () => "Write headlines that promise one clear benefit. ".repeat(40)).join("\n\n");
    await addBooks([{ name: "relearn.txt", data: new Uint8Array(Buffer.from(text)) }], "00000000-0000-4000-8000-000000000001");
    const book = await mainBrain((tx) => tx.mainBrainBook.findFirstOrThrow({ select: { id: true } }));
    let relearned = false;
    runStructured.mockImplementation(async (req: { system: string; input: { text?: string }[] }) => {
      if (!relearned && req.system.includes("one section") && /Section 2 /.test(req.input[0]?.text ?? "")) {
        relearned = true;
        await relearnBook(book.id, "00000000-0000-4000-8000-000000000001");
      }
      return base(req);
    });
    expect((await learnNextBook()).status).toBe("stopped");
    expect(await mainBrain((tx) => tx.mainBrainBook.findUniqueOrThrow({ where: { id: book.id }, select: { status: true, sectionsDone: true } }))).toEqual({ status: "QUEUED", sectionsDone: 0 });
    expect((await learnNextBook()).status).toBe("DONE");
    expect(await mainBrain((tx) => tx.mainBrainBook.findUniqueOrThrow({ where: { id: book.id }, select: { sectionsDone: true, notesWritten: true } }))).toEqual({ sectionsDone: 3, notesWritten: 5 });
  });
});
