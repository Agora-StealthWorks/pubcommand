import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { parseVideoPromoText, type HeadlineBlock } from "../../../../../modules/intel/video";

/** The headline block shown on top of a promo's transcript (VidRipper's block). */
export type TranscriptHeadline = HeadlineBlock;

/**
 * Splits a promo's copy into its headline block and the transcript. A captured video or page starts with VidRipper's
 * block lines (`videoPromoText`): those are the page's own words and win, even when some lines are missing. Otherwise
 * the review's headline (`fallback`) is used and the copy is left whole.
 */
export function transcriptParts(sourceText: string, fallback: Partial<TranscriptHeadline> | null): { headline: TranscriptHeadline; body: string } {
  const { block, transcript } = parseVideoPromoText(sourceText);
  if (block) return { headline: block, body: transcript };
  return {
    headline: { eyebrow: fallback?.eyebrow ?? null, headline: fallback?.headline ?? null, subhead: fallback?.subhead ?? null, subhead2: fallback?.subhead2 ?? null },
    body: transcript,
  };
}

type TranscriptInput = {
  title: string;
  headline: TranscriptHeadline;
  details: { label: string; value: string | null }[];
  body: string;
};

/** A Word document of a promo's transcript: the headline block on top, a few details, then the copy. */
export async function transcriptDocx(input: TranscriptInput): Promise<Buffer> {
  const { eyebrow, headline, subhead, subhead2 } = input.headline;
  const children: Paragraph[] = [new Paragraph({ text: input.title, heading: HeadingLevel.TITLE })];
  const details = input.details.filter((d) => d.value);
  for (const d of details) children.push(new Paragraph({ children: [new TextRun({ text: `${d.label}: `, bold: true }), new TextRun(d.value!)] }));
  if (eyebrow || headline || subhead || subhead2) {
    children.push(new Paragraph({ text: "", spacing: { after: 120 } }));
    if (eyebrow) children.push(new Paragraph({ children: [new TextRun({ text: eyebrow, allCaps: true, size: 20, color: "555555" })], spacing: { after: 60 } }));
    if (headline) children.push(new Paragraph({ text: headline, heading: HeadingLevel.HEADING_1, spacing: { after: 120 } }));
    if (subhead) children.push(new Paragraph({ children: [new TextRun({ text: subhead, bold: true, size: 26 })], spacing: { after: 80 } }));
    if (subhead2) children.push(new Paragraph({ children: [new TextRun({ text: subhead2, bold: true, size: 24 })], spacing: { after: 80 } }));
  }
  children.push(new Paragraph({ text: "Transcript", heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } }));
  // Blank lines start a new paragraph; single line breaks inside one are kept.
  for (const block of input.body.split(/\n\s*\n/)) {
    const rows = block.split("\n");
    children.push(new Paragraph({ children: rows.map((row, n) => new TextRun({ text: row, break: n > 0 ? 1 : undefined })), spacing: { after: 160 } }));
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
