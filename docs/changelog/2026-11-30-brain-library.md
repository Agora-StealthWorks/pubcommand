---
title: Library: upload copywriting books and the AI teaches the Brain
date: 2026-11-30
summary: You can now upload marketing and copywriting books in Master Brain, Library. The AI reads each book and writes lessons, a summary and the book's step-by-step frameworks into the Master Brain, and BrainChat uses them.
apps: [console, knowledge]
---

- **Table.** `main_brain_books` (migration `20261130150000_brain_book_library`, platform-only RLS) holds each file, its status and progress.
- **Job `brain.book-learn`** (every 5 minutes):
  - It reads one book at a time: about 8 minutes per run, under a 20-minute lease, resuming where it stopped.
  - It cuts the text into sections of about 40,000 characters (at most 40). Scanned PDFs are split into 40-page parts with `pdf-lib` and read as pages.
  - Claude writes the metadata, a lesson per section, then the summary and key frameworks.
  - Notes go in `Library/<Author>/<Title>` with source `book-library`.
  - Re-learn updates notes in place, keeping staff edits. Remove archives unedited notes. A book fails after 3 runs.
- **Code:** `modules/knowledge/books.ts` (rules, tested), `features/main-brain/books.ts` (database tests: text book, scanned PDF, failure cap), `library-actions.ts`, and the page `app/sites/admin/brain/library`.
- **New dependency:** `pdf-lib` 1.17.1 in apps/web.
- **BrainChat** now looks in the Library for copywriting questions and names the book it used.
