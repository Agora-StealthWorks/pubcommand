"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { addBooks, learnNextBook, relearnBook, removeBook } from "./books";
import { requireBrainStaff } from "./staff";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One upload request is capped at 60 MB (next.config.ts): a few books at a time. */
const UPLOAD_TOTAL_MAX = 58 * 1024 * 1024;

function go(kind: "error" | "notice", message: string): never {
  redirect(`/brain/library?${kind}=${encodeURIComponent(message)}`);
}

/** Start reading now instead of waiting for the next job run (the job also picks it up within 5 minutes). */
function startReading() {
  after(() => learnNextBook().catch((error: unknown) => console.error("[book-library] start failed", error)));
}

export async function uploadBooks(formData: FormData) {
  const staff = await requireBrainStaff();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) go("error", "Choose one or more books (PDF, Word, .txt or .md).");
  if (files.reduce((sum, f) => sum + f.size, 0) > UPLOAD_TOTAL_MAX) go("error", "That is more than 58 MB at once. Upload fewer books at a time.");
  const result = await addBooks(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))), staff.userId);
  if (result.added) startReading();
  const added = result.added ? `${result.added} ${result.added === 1 ? "book" : "books"} added. Reading starts now; each book takes a few minutes.` : "";
  if (result.refused.length) go("error", [added, `Not added: ${result.refused.join(" ")}`].filter(Boolean).join(" "));
  go("notice", added);
}

export async function relearnLibraryBook(formData: FormData) {
  const staff = await requireBrainStaff();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id) || !(await relearnBook(id, staff.userId))) go("error", "That book was not found.");
  startReading();
  go("notice", "The book will be read again. Its notes are updated in place; notes you edited are kept.");
}

export async function removeLibraryBook(formData: FormData) {
  const staff = await requireBrainStaff();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id) || !(await removeBook(id, staff.userId))) go("error", "That book was not found.");
  go("notice", "Book removed. Its notes were archived (notes you edited were kept).");
}
