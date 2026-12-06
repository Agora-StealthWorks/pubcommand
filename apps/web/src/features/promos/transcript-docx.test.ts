import { describe, expect, it } from "vitest";
import { videoPromoText } from "../../../../../modules/intel/video";
import { transcriptDocx, transcriptParts } from "./transcript-docx";

describe("transcriptParts", () => {
  it("takes a captured video's headline block off the top of the copy", () => {
    const text = "EYEBROW: FORMER CIA ADVISOR RELEASES:\nHEADLINE: THE AI BLACK PAPER\nSUBHEAD: WARNS THE BUBBLE\nSUBHEAD 2: WATCH NOW\n\nHello.\n\nMore.";
    const parts = transcriptParts(text, { headline: "From the review" });
    expect(parts.headline).toEqual({ eyebrow: "FORMER CIA ADVISOR RELEASES:", headline: "THE AI BLACK PAPER", subhead: "WARNS THE BUBBLE", subhead2: "WATCH NOW" });
    expect(parts.body).toBe("Hello.\n\nMore.");
  });

  it("uses the review's headline when the copy has no block, and keeps the copy whole", () => {
    const parts = transcriptParts("Dear reader,\r\n\r\nBuy now.", { eyebrow: null, headline: "The big one", subhead: "Sub" });
    expect(parts.headline).toEqual({ eyebrow: null, headline: "The big one", subhead: "Sub", subhead2: null });
    expect(parts.body).toBe("Dear reader,\n\nBuy now.");
  });

  it("reads back exactly what VidRipper writes", () => {
    const block = { eyebrow: "E", headline: "The headline", subhead: "S", subhead2: null };
    expect(transcriptParts(videoPromoText({ ...block, transcript: "Hello.\n\nBye." }), null)).toEqual({ headline: block, body: "Hello.\n\nBye." });
  });

  it("keeps a partial block as it is: missing lines are not filled from the review", () => {
    const parts = transcriptParts("HEADLINE: Only this\n\nCopy.", { eyebrow: "Review eyebrow", headline: "Review headline", subhead: "Review sub" });
    expect(parts.headline).toEqual({ eyebrow: null, headline: "Only this", subhead: null, subhead2: null });
  });

  it("works with no headline at all", () => {
    expect(transcriptParts("Copy.", null).headline.headline).toBeNull();
  });
});

describe("transcriptDocx", () => {
  it("builds a Word file", async () => {
    const buffer = await transcriptDocx({
      title: "WBIL6B01",
      headline: { eyebrow: "E", headline: "H", subhead: null, subhead2: null },
      details: [{ label: "Publisher", value: "Weiss" }, { label: "Publication", value: null }],
      body: "One.\n\nTwo.",
    });
    expect(buffer.subarray(0, 2).toString()).toBe("PK");
  });
});
