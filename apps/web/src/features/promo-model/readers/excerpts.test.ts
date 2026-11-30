import { describe, expect, it } from "vitest";
import {
  excerptFileText,
  FULL_OMITTED_MARK,
  fullReadingText,
  isSectionBreak,
  leadCloseExcerpt,
  monthLabel,
  openingText,
  splitLead,
  words,
} from "./excerpts";

/** n words "w1 w2 …", in lines of 10 words. */
function body(n: number, start = 1): string {
  const w = Array.from({ length: n }, (_, i) => `w${start + i}`);
  const lines: string[] = [];
  for (let i = 0; i < w.length; i += 10) lines.push(w.slice(i, i + 10).join(" "));
  return lines.join("\n");
}

const SAMPLE = `# **The $5 Stock** Elon Musk Can't Stop Talking About

> "This is the *biggest* opportunity I've seen" – Dr. Mark Skousen

Dear Reader,

My name is Mark. In the next few minutes I'll show you why one tiny company could soar.`;

describe("words", () => {
  it("splits like Python str.split()", () => {
    expect(words("  a\tb\n\nc  ")).toEqual(["a", "b", "c"]);
    expect(words("")).toEqual([]);
  });
});

describe("full reading input (mkfull.py)", () => {
  it("keeps a promo of up to 14,000 words unchanged", () => {
    const t = body(14000);
    expect(fullReadingText(t)).toEqual({ text: t, truncated: false, words: 14000 });
  });

  it("keeps the first 9,000 and last 5,000 words of a longer one", () => {
    const r = fullReadingText(body(20000));
    expect(r.truncated).toBe(true);
    const [head, tail] = r.text.split(`\n\n${FULL_OMITTED_MARK}\n\n`);
    expect(words(head!)).toHaveLength(9000);
    expect(words(head!).at(-1)).toBe("w9000");
    expect(words(tail!)).toHaveLength(5000);
    expect(words(tail!)[0]).toBe("w15001");
  });
});

describe("second-reading excerpt (mkex.py)", () => {
  it("takes the first 1,800 and last 900 words, whitespace collapsed", () => {
    const e = leadCloseExcerpt(body(5000));
    expect(words(e.opening)).toHaveLength(1800);
    expect(e.opening).not.toContain("\n");
    expect(words(e.closing)[0]).toBe("w4101");
    expect(words(e.closing)).toHaveLength(900);
  });

  it("has no closing when the promo has 2,900 words or fewer", () => {
    expect(leadCloseExcerpt(body(2900)).closing).toBe("");
    expect(words(leadCloseExcerpt(body(2901)).closing)).toHaveLength(900);
  });

  it("lays the file out like the testbed", () => {
    const text = excerptFileText({ opening: "open", closing: "close" }, "front-end", "2025-11");
    expect(text).toBe(
      "LAUNCH MONTH: November 2025\nOFFER TYPE: front-end (low-price entry offer to new readers)\n\n--- OPENING (first ~1800 words) ---\nopen\n\n--- CLOSING (last ~900 words) ---\nclose\n",
    );
    expect(excerptFileText({ opening: "o", closing: "" }, "back-end")).toContain("LAUNCH MONTH: unknown\nOFFER TYPE: back-end (high-price offer, mostly to existing customers)");
  });

  it("accepts only YYYY-MM launch months", () => {
    expect(monthLabel("2024-02")).toBe("February 2024");
    expect(() => monthLabel("2024-13")).toThrow();
    expect(() => monthLabel("TPU promo, pulled 0.8")).toThrow();
  });
});

describe("opening (mkblind.py opener)", () => {
  it("strips markdown marks, collapses whitespace and keeps 170 words", () => {
    const o = openingText(SAMPLE);
    expect(o.startsWith('The $5 Stock Elon Musk Can\'t Stop Talking About "This is the biggest opportunity')).toBe(true);
    expect(o).not.toMatch(/[#*_>|`\n]/);
    expect(words(openingText(`${SAMPLE}\n${body(400)}`))).toHaveLength(170);
  });
});

describe("true lead splitter (candidate)", () => {
  it("ends at the first subhead after word 800", () => {
    const copy = `${body(500)}\n\n## Early Subhead Is Kept\n\n${body(400, 501)}\n\n## Why This Matters Now\n\n${body(800, 901)}`;
    const r = splitLead(copy);
    expect(r.endedAt).toBe("break");
    expect(r.lead).toContain("Early Subhead Is Kept");
    expect(r.lead).not.toContain("Why This Matters");
    expect(r.words).toBe(500 + 5 + 400);
  });

  it("caps at 1,000 words when no break comes", () => {
    const r = splitLead(body(3000));
    expect(r).toMatchObject({ endedAt: "cap", words: 1000 });
    expect(words(r.lead).at(-1)).toBe("w1000");
  });

  it("returns the whole text when the promo is shorter", () => {
    expect(splitLead(body(300))).toMatchObject({ endedAt: "end", words: 300 });
  });

  it("recognises subheads and section breaks", () => {
    for (const line of ["## Heading", "**The Secret Behind It All**", "---", "* * *", "HOW TO CLAIM YOUR COPY", "The Real Reason Banks Are Scared"]) {
      expect(isSectionBreak(line), line).toBe(true);
    }
    for (const line of ["", "And that is why I wrote to you today.", "I", "Dear Reader,"]) expect(isSectionBreak(line), line).toBe(false);
  });
});
