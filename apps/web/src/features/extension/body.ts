/**
 * Reads an extension request's JSON body once, as text, and parses it. A body that does not parse
 * (cut off on the way, or empty) gets a clear error that says how much arrived, instead of the parser's
 * "Send JSON." The byte counts (never the content) are logged so a lost upload can be traced.
 */
export type ExtensionBody =
  | { ok: true; value: Record<string, unknown>; bytes: number; declared: number | null }
  | { ok: false; error: string; bytes: number; declared: number | null };

export function incompleteCaptureError(bytes: number): string {
  return `The capture arrived incomplete (${bytes} bytes). Try again, or paste the page link instead.`;
}

export function parseExtensionBody(text: string, declared: number | null): ExtensionBody {
  const bytes = Buffer.byteLength(text);
  let value: unknown = null;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: incompleteCaptureError(bytes), bytes, declared };
  return { ok: true, value: value as Record<string, unknown>, bytes, declared };
}

export async function readExtensionBody(request: Request, label: string): Promise<ExtensionBody> {
  const header = request.headers.get("content-length");
  const declared = header && /^\d+$/.test(header) ? Number(header) : null;
  const text = await request.text().catch(() => "");
  const result = parseExtensionBody(text, declared);
  if (!result.ok || (declared !== null && declared !== result.bytes)) {
    console.warn(`[extension] ${label}: body ${result.ok ? "size mismatch" : "did not parse"} (content-length ${declared ?? "none"}, received ${result.bytes} bytes)`);
  } else {
    console.info(`[extension] ${label}: content-length ${declared ?? "none"}, received ${result.bytes} bytes`);
  }
  return result;
}
