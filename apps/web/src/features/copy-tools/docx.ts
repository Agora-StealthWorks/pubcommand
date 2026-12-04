import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { platformDocLines, type PlatformDoc } from "../../../../../modules/copy-tools/platform";

// The copy platform brief as copywriters know it: Calibri, 16pt body, a 48pt bold centered title.
// docx sizes are half-points.
const FONT = "Calibri";
const BODY = 32;
const TITLE = 96;

const run = (text: string, bold = false) => new TextRun({ text, bold, size: BODY, font: FONT });

/** The "COPY PLATFORM" Word document (attached to the email and downloadable from the platform page). */
export async function platformDocx(doc: PlatformDoc): Promise<Buffer> {
  const children = platformDocLines(doc).map((line) => {
    switch (line.kind) {
      case "title":
        return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: line.text, bold: true, size: TITLE, font: FONT })] });
      case "field":
        return new Paragraph({ spacing: { after: 120 }, children: [run(`${line.label}: ${line.value}`, true)] });
      case "heading":
        return new Paragraph({ spacing: { before: 240, after: 80 }, children: [run(line.text, true)] });
      case "paragraph":
        return new Paragraph({ spacing: { after: 120 }, children: line.text.split("\n").map((part, i) => (i === 0 ? run(part) : new TextRun({ text: part, break: 1, size: BODY, font: FONT }))) });
      case "bullet":
        return new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 60 },
          children: line.label ? [run(`${line.label}: `, true), run(line.text)] : [run(line.text)],
        });
    }
  });
  const document = new Document({ creator: "PubCommand", title: "Copy platform", sections: [{ children }] });
  return Packer.toBuffer(document);
}
