import { extensionOf } from "../../../../modules/knowledge/attachments";

/** Below this many characters, a PDF is treated as scanned (no text layer). */
export const SCANNED_PDF_TEXT_MIN = 400;

export type Extracted = { text: string; scanned: boolean };

/** Text from an uploaded file: Word, PDF, Excel, plain text, Markdown, CSV, JSON or HTML. */
export async function extractUploadText(name: string, data: Buffer): Promise<Extracted | { error: string }> {
  const ext = extensionOf(name);
  if (ext === "docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: data });
    return value.trim() ? { text: value.trim(), scanned: false } : { error: `${name} has no text in it.` };
  }
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    let text = "";
    try {
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const result = await extractText(pdf, { mergePages: true });
      text = (Array.isArray(result.text) ? result.text.join("\n") : result.text).trim();
    } catch {
      text = "";
    }
    return text.length < SCANNED_PDF_TEXT_MIN ? { text: "", scanned: true } : { text, scanned: false };
  }
  if (ext === "xlsx") {
    const text = await xlsxText(data);
    return text ? { text, scanned: false } : { error: `${name} has no rows in it.` };
  }
  if (["txt", "md", "markdown", "csv", "tsv", "json"].includes(ext)) {
    const text = data.toString("utf8").replace(/^﻿/, "").trim();
    return text ? { text, scanned: false } : { error: `${name} is empty.` };
  }
  if (ext === "html" || ext === "htm") {
    const text = data
      .toString("utf8")
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n\n")
      .trim();
    return text ? { text, scanned: false } : { error: `${name} has no text in it.` };
  }
  return { error: `${name}: upload Word (.docx), PDF, Excel (.xlsx), text, Markdown, CSV, JSON or HTML files.` };
}


function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const v = value as { text?: unknown; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("");
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    return "";
  }
  return String(value);
}

/** Every sheet of a workbook as text: one line per row, cells joined with " | ", the sheet name as a heading. */
export async function xlsxText(data: Buffer): Promise<string> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data as unknown as ArrayBuffer);
  const out: string[] = [];
  for (const sheet of workbook.worksheets) {
    const lines: string[] = [];
    sheet.eachRow((row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      const line = values.map(cellText).map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | ");
      if (line) lines.push(line);
    });
    if (lines.length) out.push(`## ${sheet.name}\n${lines.join("\n")}`);
  }
  return out.join("\n\n").trim();
}
