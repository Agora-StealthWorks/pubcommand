import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { downloadName, pageShotsPdf, videoDocx } from "./video-docs";

describe("VidRipper downloads", () => {
  it("lays out the Word doc as VidRipper does: headline block on top, details, then the copy", async () => {
    const doc = await videoDocx({
      name: "AI Wealth Transfer",
      eyebrow: "EXCLUSIVE BRIEFING:",
      headline: "The AI Wealth Transfer Has Begun",
      subhead: "Why 2027 could rewrite the rich list",
      subhead2: null,
      details: [["Creative code", "Non-Agora"], ["Publisher", "Weiss Ratings"], ["Publication", null]],
      body: "First paragraph of the page.\nSecond paragraph.",
      bodyLabel: "Copy",
    });
    const xml = strFromU8(unzipSync(new Uint8Array(doc))["word/document.xml"]!);
    expect(xml.indexOf("EXCLUSIVE BRIEFING:")).toBeLessThan(xml.indexOf("The AI Wealth Transfer Has Begun"));
    expect(xml).toContain('<w:sz w:val="52"/>'); // the headline at 26pt
    expect(xml).toContain("Weiss Ratings");
    expect(xml).not.toContain("Publication:");
    expect(xml).toContain("Second paragraph.");
  });

  it("puts the full-page screenshot pieces into a PDF, one page each at the page's width", async () => {
    // The smallest valid JPEG: a 1x1 white pixel.
    const jpeg = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64"));
    const bytes = await pageShotsPdf({ title: "Promo", shots: [{ data: jpeg, width: 1200, height: 3200 }, { data: jpeg, width: 1200, height: 600 }] });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(612);
    expect(Math.round(pdf.getPage(0).getHeight())).toBe(1632);
  });

  it("names downloads safely", () => {
    expect(downloadName('AI: "Wealth" / Transfer', "pdf")).toBe("AI Wealth  Transfer.pdf");
    expect(downloadName("", "docx")).toBe("promo.docx");
  });
});
