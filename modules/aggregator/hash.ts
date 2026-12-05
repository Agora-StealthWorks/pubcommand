import { createHash } from "node:crypto";

// Server only: kept out of feed.ts, which the feed wizard (a client component) imports.
/** Hash of the article's words, so the same story at two addresses is caught. Null for very short text. */
export function contentHash(text: string): string | null {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 60) return null;
  return createHash("sha256").update(words.slice(0, 400).join(" ")).digest("hex");
}
