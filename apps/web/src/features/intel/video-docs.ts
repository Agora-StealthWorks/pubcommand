import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument } from "pdf-lib";

/**
 * VidRipper's downloads.
 *
 * - The Word doc, as the original VidRipper made it: the promo's headline block on top in descending prominence
 *   (eyebrow 13pt, headline 26pt, subhead 16pt, subhead2 14pt, all bold; the promo's name when there is no
 *   headline), a few details, then the transcript, or for an HTML transcript page its copy.
 * - The page's PDF: the full-page screenshot the PubCommand Extension took in the browser, top to bottom, one PDF
 *   page per piece at the page's width (like a GoFullPage export), so the design can be read and shared.
 */

export type VideoDocInput = {
  name: string;
  eyebrow: string | null;
  headline: string | null;
  subhead: string | null;
  subhead2: string | null;
  details: [string, string | null][];
  /** The transcript, or the page's copy. */
  body: string;
  /** "Transcript" or "Copy". */
  bodyLabel: string;
};

const PT = (points: number) => points * 2; // docx sizes are in half-points

export async function videoDocx(input: VideoDocInput): Promise<Buffer> {
  const block: [string | null, number][] = [
    [input.eyebrow, 13],
    [input.headline, 26],
    [input.subhead, 16],
    [input.subhead2, 14],
  ];
  const top = block.some(([text]) => text)
    ? block.filter(([text]) => text).map(([text, size]) => new Paragraph({ children: [new TextRun({ text: text!, bold: true, size: PT(size) })], spacing: { after: 120 } }))
    : [new Paragraph({ text: input.name, heading: HeadingLevel.HEADING_1 })];
  const details = input.details
    .filter((pair): pair is [string, string] => Boolean(pair[1]))
    .map(([label, value]) => new Paragraph({ children: [new TextRun({ text: `${label}: `, bold: true, size: PT(10) }), new TextRun({ text: value, size: PT(10) })] }));
  // Paragraphs: blank lines split them; a transcript page's copy often has one line per paragraph.
  const parts = input.body.includes("\n\n") ? input.body.split(/\n{2,}/) : input.body.split(/\n+/);
  const body = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => new Paragraph({ children: [new TextRun({ text: part, size: PT(11) })], spacing: { after: 160 } }));
  return Packer.toBuffer(
    new Document({
      creator: "PubCommand VidRipper",
      title: input.name,
      sections: [
        {
          children: [
            ...top,
            new Paragraph({ text: "" }),
            ...details,
            new Paragraph({ text: input.bodyLabel, heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } }),
            ...(body.length ? body : [new Paragraph({ children: [new TextRun({ text: "No text yet.", italics: true })] })]),
          ],
        },
      ],
    }),
  );
}

/** Points across a PDF page (US Letter width); each piece keeps its proportions. */
const PAGE_WIDTH = 612;

export async function pageShotsPdf(input: { title: string; shots: { data: Uint8Array; width: number; height: number }[] }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(input.title);
  pdf.setCreator("PubCommand VidRipper");
  for (const shot of input.shots) {
    const image = await pdf.embedJpg(shot.data);
    const height = (PAGE_WIDTH * shot.height) / shot.width;
    const page = pdf.addPage([PAGE_WIDTH, height]);
    page.drawImage(image, { x: 0, y: 0, width: PAGE_WIDTH, height });
  }
  return pdf.save();
}

/** A safe file name from a promo's name. */
export function downloadName(name: string, extension: string): string {
  return `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "promo"}.${extension}`;
}
