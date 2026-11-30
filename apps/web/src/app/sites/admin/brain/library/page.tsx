import { Button, Label } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { mainBrain } from "@/features/main-brain/db";
import { relearnLibraryBook, removeLibraryBook, uploadBooks } from "@/features/main-brain/library-actions";
import { brainStaff } from "@/features/main-brain/staff";
import { bookFolder } from "../../../../../../../../modules/knowledge/books";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { QUEUED: "Waiting", READING: "Reading", DONE: "Learned", FAILED: "Failed" };
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  if (!(await brainStaff())) return <Denied />;
  const books = await mainBrain((tx) =>
    tx.mainBrainBook.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, title: true, author: true, category: true, filename: true, size: true, status: true, sectionsDone: true, sectionsTotal: true, notesWritten: true, scanned: true, error: true, createdAt: true },
    }),
  );
  const reading = books.some((b) => b.status === "QUEUED" || b.status === "READING");
  return (
    <div className="max-w-4xl">
      {reading ? <meta httpEquiv="refresh" content="20" /> : null}
      <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
      <p className="mt-1 text-sm text-muted">
        Upload marketing and copywriting books. The AI reads each one and teaches the Master Brain: a lesson note for every part of the book, a summary, and the book&apos;s step-by-step frameworks as checklists. BrainChat and the other tools then use them.
      </p>
      <div className="mt-4">
        <Flash error={query.error} notice={query.notice} />
      </div>
      <form action={uploadBooks} className="space-y-4 rounded-xl border border-line bg-white p-5">
        <div>
          <Label htmlFor="library-files">Books</Label>
          <input
            id="library-files"
            name="files"
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md,application/pdf"
            required
            className="mt-1 block w-full rounded-md border border-dashed border-line bg-canvas px-3 py-6 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white"
          />
          <p className="mt-1 text-xs text-muted">PDF, Word (.docx), .txt or .md. Up to 58 MB per upload, so add big books a few at a time. Scanned PDFs work too: the AI reads the pages.</p>
        </div>
        <Button type="submit" className="w-full sm:w-auto">
          Add books
        </Button>
      </form>

      <section className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Books ({books.length})</h2>
        {books.length === 0 ? (
          <p className="rounded-xl border border-line bg-white px-4 py-6 text-sm text-muted">No books yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
            {books.map((book) => (
              <li key={book.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{book.title}</p>
                  <p className="text-xs text-muted">
                    {[book.author, book.category, mb(book.size), book.scanned ? "scanned" : null].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-0.5 text-xs">
                    <span className={book.status === "FAILED" ? "font-medium text-[#912018]" : book.status === "DONE" ? "font-medium text-[#067647]" : "font-medium"}>{STATUS[book.status] ?? book.status}</span>
                    {book.status === "READING" && book.sectionsTotal ? <span className="text-muted"> · part {book.sectionsDone} of {book.sectionsTotal}</span> : null}
                    {book.notesWritten ? <span className="text-muted"> · {book.notesWritten} notes</span> : null}
                    {book.error && book.status !== "DONE" ? <span className="text-muted"> · {book.error}</span> : null}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {book.notesWritten ? (
                    <Link href={`/brain?folder=${encodeURIComponent(bookFolder(book))}`} className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-canvas">
                      Open notes
                    </Link>
                  ) : null}
                  <form action={relearnLibraryBook}>
                    <input type="hidden" name="id" value={book.id} />
                    <button type="submit" className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-canvas">
                      Re-learn
                    </button>
                  </form>
                  <form action={removeLibraryBook}>
                    <input type="hidden" name="id" value={book.id} />
                    <button type="submit" className="rounded-md border border-line px-3 py-1.5 text-sm text-[#912018] hover:bg-canvas">
                      Remove
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
