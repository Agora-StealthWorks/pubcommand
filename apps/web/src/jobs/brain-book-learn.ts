import { defineJob } from "@/lib/jobs/types";
import { learnNextBook } from "@/features/main-brain/books";

/**
 * Book Library: read the next uploaded book (or continue one in progress) for about 8 minutes,
 * writing a lesson note per section, then the book's summary and key-frameworks notes. Runs every
 * 5 minutes so a long book is read over several runs.
 */
export const brainBookLearn = defineJob({
  name: "brain.book-learn",
  description: "Read uploaded Book Library books and write their lesson, summary and framework notes into the Master Brain.",
  schedule: "*/5 * * * *",
  async run() {
    return learnNextBook();
  },
});
