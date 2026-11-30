import { describe, expect, it } from "vitest";
import { bookFolder, cleanLesson, lessonNote, sectionKey, splitBook, summaryKey, titleFromFilename } from "./books";

const book = { id: "b1", title: "The Ultimate Sales Letter", author: "Dan Kennedy", category: "Copywriting", niche: "general" as const };

describe("Book Library", () => {
  it("splits a book at paragraph breaks into sections of about the target size", () => {
    const paragraph = "word ".repeat(200).trim(); // ~1,000 chars
    const text = Array.from({ length: 100 }, () => paragraph).join("\n\n"); // ~100k chars
    const sections = splitBook(text, 20_000);
    expect(sections.length).toBeGreaterThanOrEqual(4);
    expect(sections.length).toBeLessThanOrEqual(6);
    for (const s of sections) expect(s.startsWith("word")).toBe(true); // cut between paragraphs
    expect(sections.join("").replace(/\s/g, "").length).toBe(text.replace(/\s/g, "").length);
  });

  it("never makes more than the maximum number of sections", () => {
    const text = Array.from({ length: 2000 }, () => "x".repeat(500)).join("\n\n"); // 1M chars
    expect(splitBook(text, 10_000, 40).length).toBeLessThanOrEqual(41);
    expect(splitBook("   ")).toEqual([]);
  });

  it("files notes under Library/<author>/<title> with stable keys", () => {
    expect(bookFolder(book)).toBe("Library/Dan Kennedy/The Ultimate Sales Letter");
    expect(bookFolder({ title: "A/B Tests", author: null })).toBe("Library/Unknown author/A-B Tests");
    expect(sectionKey("b1", 3)).toBe("book-library:b1:section:3");
    expect(summaryKey("b1")).toBe("book-library:b1:summary");
  });

  it("keeps a real lesson and drops skipped or empty ones", () => {
    expect(cleanLesson({ skip: true, title: "Index", lesson: "", techniques: [] })).toBeNull();
    expect(cleanLesson({ skip: false, title: "Hi", lesson: "too short", techniques: [] })).toBeNull();
    const lesson = cleanLesson({ skip: false, title: "Step 1: Get into the customer", lesson: "Know the customer. ".repeat(10), techniques: ["Customer questionnaire"] })!;
    const note = lessonNote(book, 0, 12, lesson);
    expect(note.title).toBe("The Ultimate Sales Letter: Step 1: Get into the customer");
    expect(note.body).toMatch(/^---\nniche: general\ntags: \[library, lesson, copywriting\]/);
    expect(note.body).toContain("section 1 of 12");
    expect(note.body).toContain("**Techniques:** Customer questionnaire");
  });

  it("makes a readable title from a file name", () => {
    expect(titleFromFilename("No_B.S._Direct-Marketing.pdf")).toBe("No B.S. Direct - Marketing");
    expect(titleFromFilename(".pdf")).toBe("Untitled book");
  });
});
