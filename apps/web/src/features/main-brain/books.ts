import { runStructured, type AiInput } from "@pubcommand/ai";
import { appendPlatformAudit, type Prisma } from "@pubcommand/db";
import {
  BOOK_CATEGORIES,
  BOOK_EXTENSIONS,
  BOOK_MAX_BYTES,
  BOOK_SOURCE,
  bookFolder,
  cleanLesson,
  frameworksKey,
  frameworksNote,
  LESSON_SCHEMA,
  LESSON_SYSTEM,
  lessonNote,
  META_SCHEMA,
  META_SYSTEM,
  SCANNED_PAGES_PER_PART,
  sectionKey,
  splitBook,
  SUMMARY_SCHEMA,
  SUMMARY_SYSTEM,
  summaryKey,
  summaryNote,
  titleFromFilename,
  type BookMeta,
} from "../../../../../modules/knowledge/books";
import { extensionOf } from "../../../../../modules/knowledge/attachments";
import { mainBrain } from "./db";
import { uniqueMainSlug } from "./learn";

/** A run reads for at most this long, then leaves the book for the next run (jobs stop at 15 minutes). */
const RUN_BUDGET_MS = 8 * 60_000;
/** A book whose run stopped without letting go (a restart) is picked up again after this. */
const LEASE_MS = 20 * 60_000;
const MAX_ATTEMPTS = 3;
/** Below this many characters of text a PDF is treated as scanned and read by the AI as pages. */
const SCANNED_TEXT_MIN = 2000;
const SUMMARY_INPUT_MAX = 180_000;

const CONTENT_TYPES: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown", epub: "application/epub+zip" };

export type BookUpload = { name: string; data: Uint8Array<ArrayBuffer> };

/** Queue uploaded books for reading. Returns how many were added and why any were refused. */
export async function addBooks(files: BookUpload[], staffId: string): Promise<{ added: number; refused: string[] }> {
  const refused: string[] = [];
  let added = 0;
  for (const file of files) {
    const ext = extensionOf(file.name);
    if (!(BOOK_EXTENSIONS as readonly string[]).includes(ext) || ext === "epub") {
      refused.push(`${file.name}: use a PDF, Word (.docx), .txt or .md file.`);
      continue;
    }
    if (file.data.length === 0 || file.data.length > BOOK_MAX_BYTES) {
      refused.push(`${file.name}: ${file.data.length === 0 ? "the file is empty" : "larger than 55 MB"}.`);
      continue;
    }
    const book = await mainBrain((tx) =>
      tx.mainBrainBook.create({
        data: { title: titleFromFilename(file.name), filename: file.name.slice(0, 200), contentType: CONTENT_TYPES[ext] ?? "application/octet-stream", size: file.data.length, data: file.data, createdById: staffId },
        select: { id: true },
      }),
    );
    await appendPlatformAudit({ actorId: staffId, action: "main_brain_book.created", targetType: "main_brain_book", targetId: book.id, metadata: { size: file.data.length, ext } });
    added += 1;
  }
  return { added, refused };
}

/** Read the book again from the start (its notes are updated in place; notes staff edited are kept). */
export async function relearnBook(bookId: string, staffId: string): Promise<boolean> {
  const done = await mainBrain((tx) =>
    tx.mainBrainBook.updateMany({ where: { id: bookId, deletedAt: null }, data: { status: "QUEUED", sectionsDone: 0, sectionsTotal: 0, notesWritten: 0, attempts: 0, error: null, startedAt: null, finishedAt: null } }),
  );
  if (done.count) await appendPlatformAudit({ actorId: staffId, action: "main_brain_book.relearn", targetType: "main_brain_book", targetId: bookId });
  return done.count === 1;
}

/** Remove a book: the file is dropped and the notes it wrote are archived (except notes staff edited). */
export async function removeBook(bookId: string, staffId: string): Promise<boolean> {
  const removed = await mainBrain(async (tx) => {
    const book = await tx.mainBrainBook.updateMany({ where: { id: bookId, deletedAt: null }, data: { deletedAt: new Date(), data: new Uint8Array(0), status: "FAILED", error: "Removed." } });
    if (!book.count) return null;
    const notes = await tx.mainBrainNote.updateMany({ where: { source: BOOK_SOURCE, key: { startsWith: `${BOOK_SOURCE}:${bookId}:` }, editedAt: null, deletedAt: null }, data: { deletedAt: new Date() } });
    return notes.count;
  });
  if (removed === null) return false;
  await appendPlatformAudit({ actorId: staffId, action: "main_brain_book.deleted", targetType: "main_brain_book", targetId: bookId, metadata: { notesArchived: removed } });
  return true;
}

type Section = AiInput;

/** Thrown when another run, Re-learn or Remove took the book over: the run stops without counting a failure. */
class LeaseLost extends Error {}

/**
 * The book's sections, built on demand: text pieces, or 40-page parts of a scanned PDF that the AI
 * reads as page images (only the parts a run reads are built).
 */
async function sectionsOf(book: { filename: string; data: Buffer }): Promise<{ count: number; get: (n: number) => Promise<Section>; scanned: boolean }> {
  const ext = extensionOf(book.filename);
  let text = "";
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    try {
      const result = await extractText(await getDocumentProxy(new Uint8Array(book.data)), { mergePages: true });
      text = (Array.isArray(result.text) ? result.text.join("\n") : result.text).trim();
    } catch {
      text = "";
    }
    if (text.length < SCANNED_TEXT_MIN) {
      const { PDFDocument } = await import("pdf-lib");
      const source = await PDFDocument.load(book.data, { ignoreEncryption: true });
      const pages = source.getPageCount();
      return {
        count: Math.ceil(pages / SCANNED_PAGES_PER_PART),
        scanned: true,
        async get(n) {
          const from = n * SCANNED_PAGES_PER_PART;
          const part = await PDFDocument.create();
          const copied = await part.copyPages(source, Array.from({ length: Math.min(SCANNED_PAGES_PER_PART, pages - from) }, (_, i) => from + i));
          for (const page of copied) part.addPage(page);
          return { type: "pdf", base64: Buffer.from(await part.save()).toString("base64"), title: `Pages ${from + 1}–${Math.min(from + SCANNED_PAGES_PER_PART, pages)}` };
        },
      };
    }
  } else if (ext === "docx") {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: book.data })).value.trim();
  } else {
    text = book.data.toString("utf8").replace(/^\uFEFF/, "").trim();
  }
  const pieces = splitBook(text);
  return { count: pieces.length, scanned: false, get: async (n) => ({ type: "text", text: pieces[n]! }) };
}

/**
 * Write or update one of the book's notes, only while this run still holds the book (the row is
 * locked FOR SHARE, so a Remove waits and then archives the note too). Notes staff edited or
 * archived are left alone.
 */
async function upsertNote(key: string, note: { title: string; body: string }, book: BookMeta, lease: Date, meta: Record<string, unknown>): Promise<boolean> {
  return mainBrain(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM main_brain_books WHERE id = ${book.id}::uuid AND started_at = ${lease} AND deleted_at IS NULL FOR SHARE`;
    if (!held.length) throw new LeaseLost();
    const existing = await tx.mainBrainNote.findUnique({ where: { key }, select: { id: true, editedAt: true, deletedAt: true } });
    const folder = bookFolder(book);
    if (existing) {
      if (existing.editedAt || existing.deletedAt) return false;
      await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: note.title, body: note.body, folder, niche: book.niche }, select: { id: true } });
      return true;
    }
    await tx.mainBrainNote.create({
      data: { key, title: note.title, slug: await uniqueMainSlug(tx, note.title), body: note.body, folder, niche: book.niche, origin: "IMPORTED", source: BOOK_SOURCE, originMeta: { bookId: book.id, ...meta } as never },
      select: { id: true },
    });
    return true;
  });
}

type BookRow = { id: string; title: string; filename: string; author: string | null; category: string; niche: string };

/** Title, author, category and niche from the first pages (only while the title is still the file name). */
async function readMeta(book: BookRow, first: Section | undefined, save: (data: { title: string; author: string | null; category: string; niche: string }) => Promise<void>): Promise<BookMeta> {
  const base: BookMeta = { id: book.id, title: book.title, author: book.author, category: book.category, niche: (["finance", "health", "general"] as const).find((n) => n === book.niche) ?? "general" };
  if (!first || book.title !== titleFromFilename(book.filename)) return base;
  const input: AiInput[] = first.type === "text" ? [{ type: "text", text: first.text.slice(0, 8000) }] : [first];
  const result = await runStructured<{ title: string; author: string | null; category: string; niche: BookMeta["niche"] }>({ feature: "master-brain.book-details", system: META_SYSTEM, input, schema: META_SCHEMA as unknown as Record<string, unknown>, effort: "low", maxTokens: 1000 });
  if (result.status !== "ok") return base;
  const meta: BookMeta = {
    id: book.id,
    title: result.data.title?.trim().slice(0, 200) || book.title,
    author: result.data.author?.trim().slice(0, 120) || null,
    category: (BOOK_CATEGORIES as readonly string[]).includes(result.data.category) ? result.data.category : book.category,
    niche: result.data.niche ?? base.niche,
  };
  await save({ title: meta.title, author: meta.author, category: meta.category, niche: meta.niche });
  return meta;
}

export type BookRunReport = { book: string | null; sectionsRead: number; notesWritten: number; status: string };

/**
 * One run of the reading job: take the next queued book (or continue one left in progress), read as
 * many sections as fit in RUN_BUDGET_MS, writing a lesson note per section, then the summary and the
 * key-frameworks notes. The claim time is the run's token: every write checks it, so a Re-learn,
 * a Remove or another run taking over stops this one. Gives up after 3 failed runs.
 */
export async function learnNextBook(now = Date.now()): Promise<BookRunReport> {
  const candidate = await mainBrain((tx) =>
    tx.mainBrainBook.findFirst({
      // A run updates the row after every section, so a READING book untouched for LEASE_MS was abandoned.
      where: { deletedAt: null, OR: [{ status: "QUEUED" }, { status: "READING", OR: [{ startedAt: null }, { updatedAt: { lt: new Date(now - LEASE_MS) } }] }] },
      orderBy: { createdAt: "asc" },
      select: { id: true, startedAt: true },
    }),
  );
  if (!candidate) return { book: null, sectionsRead: 0, notesWritten: 0, status: "idle" };
  const lease = new Date(now);
  const claimed = await mainBrain((tx) =>
    tx.mainBrainBook.updateMany({ where: { id: candidate.id, startedAt: candidate.startedAt, deletedAt: null, status: { in: ["QUEUED", "READING"] } }, data: { status: "READING", startedAt: lease } }),
  );
  if (claimed.count !== 1) return { book: null, sectionsRead: 0, notesWritten: 0, status: "busy" };
  /** A write that only lands while this run still holds the book. */
  const guarded = async (data: Prisma.MainBrainBookUpdateManyMutationInput) => {
    const done = await mainBrain((tx) => tx.mainBrainBook.updateMany({ where: { id: candidate.id, startedAt: lease, deletedAt: null }, data }));
    if (done.count !== 1) throw new LeaseLost();
  };
  const book = (await mainBrain((tx) =>
    tx.mainBrainBook.findUnique({ where: { id: candidate.id }, select: { id: true, title: true, filename: true, author: true, category: true, niche: true, data: true, sectionsDone: true } }),
  ))!;
  let read = 0;
  let written = 0;
  try {
    const data = Buffer.from(book.data.buffer, book.data.byteOffset, book.data.byteLength);
    const sections = await sectionsOf({ filename: book.filename, data });
    if (!sections.count) throw new Error("No text could be read from this file.");
    const meta = await readMeta(book, book.sectionsDone === 0 ? await sections.get(0) : undefined, (m) => guarded(m));
    await guarded({ sectionsTotal: sections.count, scanned: sections.scanned });
    for (let n = book.sectionsDone; n < sections.count; n += 1) {
      if (Date.now() - now > RUN_BUDGET_MS) {
        // Out of time: let go so the next run continues from here.
        await guarded({ startedAt: null });
        return { book: book.id, sectionsRead: read, notesWritten: written, status: "READING" };
      }
      const result = await runStructured<unknown>({
        feature: "master-brain.book-learn",
        system: LESSON_SYSTEM,
        input: [{ type: "text", text: `Book: ${meta.title}${meta.author ? ` by ${meta.author}` : ""}. Section ${n + 1} of ${sections.count}.` }, await sections.get(n)],
        schema: LESSON_SCHEMA as unknown as Record<string, unknown>,
        effort: "low",
        maxTokens: 8000,
      });
      if (result.status === "unavailable") throw new Error(result.reason);
      if (result.status === "failed") throw new Error(`Section ${n + 1}: ${result.reason}`);
      const lesson = cleanLesson(result.data);
      if (lesson && (await upsertNote(sectionKey(book.id, n), lessonNote(meta, n, sections.count, lesson), meta, lease, { section: n }))) written += 1;
      read += 1;
      await guarded({ sectionsDone: n + 1, notesWritten: { increment: lesson ? 1 : 0 } });
    }
    // Summary and frameworks from the lessons written.
    await guarded({ error: null }); // keeps the lease fresh before the long summary call
    const lessons = await mainBrain((tx) =>
      tx.mainBrainNote.findMany({ where: { key: { startsWith: `${BOOK_SOURCE}:${book.id}:section:` }, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { title: true, body: true } }),
    );
    let extra = 0;
    if (lessons.length) {
      const joined = lessons.map((l) => `## ${l.title}\n\n${l.body.replace(/^---[\s\S]*?---\n/, "")}`).join("\n\n").slice(0, SUMMARY_INPUT_MAX);
      const result = await runStructured<{ summary: string; frameworks: string }>({ feature: "master-brain.book-summary", system: SUMMARY_SYSTEM, input: [{ type: "text", text: `Book: ${meta.title}${meta.author ? ` by ${meta.author}` : ""}\n\n${joined}` }], schema: SUMMARY_SCHEMA as unknown as Record<string, unknown>, effort: "medium", maxTokens: 16000 });
      if (result.status !== "ok") throw new Error(`Summary: ${result.status === "failed" ? result.reason : "the AI is not set up"}`);
      if (result.data.summary?.trim() && (await upsertNote(summaryKey(book.id), summaryNote(meta, result.data.summary), meta, lease, { part: "summary" }))) extra += 1;
      if (result.data.frameworks?.trim() && (await upsertNote(frameworksKey(book.id), frameworksNote(meta, result.data.frameworks), meta, lease, { part: "frameworks" }))) extra += 1;
      written += extra;
    }
    const total = await mainBrain((tx) => tx.mainBrainNote.count({ where: { key: { startsWith: `${BOOK_SOURCE}:${book.id}:` }, deletedAt: null } }));
    await guarded({ status: "DONE", finishedAt: new Date(), startedAt: null, error: null, notesWritten: total });
    await appendPlatformAudit({ actorId: null, action: "main_brain_book.learned", targetType: "main_brain_book", targetId: book.id, metadata: { sections: sections.count, notes: total, scanned: sections.scanned } });
    return { book: book.id, sectionsRead: read, notesWritten: written, status: "DONE" };
  } catch (error) {
    if (error instanceof LeaseLost) return { book: book.id, sectionsRead: read, notesWritten: written, status: "stopped" };
    const message = (error instanceof Error ? error.message : "Reading failed.").slice(0, 500);
    console.error("[book-library] reading failed", book.id, message);
    try {
      await guarded({ attempts: { increment: 1 }, error: message, startedAt: null });
      await mainBrain((tx) => tx.mainBrainBook.updateMany({ where: { id: book.id, attempts: { gte: MAX_ATTEMPTS }, deletedAt: null, startedAt: null }, data: { status: "FAILED" } }));
    } catch {
      return { book: book.id, sectionsRead: read, notesWritten: written, status: "stopped" };
    }
    const after = await mainBrain((tx) => tx.mainBrainBook.findUnique({ where: { id: book.id }, select: { status: true } }));
    return { book: book.id, sectionsRead: read, notesWritten: written, status: after?.status ?? "READING" };
  }
}
