import { NextRequest } from "next/server";

/**
 * Wrap every route handler that accepts a request body (POST, PUT, PATCH, DELETE) in this.
 *
 * Why: our middleware runs on the Node.js runtime. Next 15.5 then swaps the request body for its
 * buffered copy without waiting for the upload to finish (next-server.js calls `body.finalize()`
 * unawaited). Chunks that arrive after the middleware returns and before the route starts reading are
 * lost to the route. So a handler that awaits anything that yields to the event loop (a token or DB
 * check, `currentRequest()` on a custom domain, even a 1 ms timer) before it reads the body gets a
 * cut-off body on a slow upload: JSON that does not parse, "Failed to parse body as FormData".
 * Reproduced on a production build with 8 MB bodies sent in 64 KB chunks.
 *
 * This reads the whole body as the very first thing (before any other await) and hands the handler an
 * equivalent request backed by that buffer, so the handler can await whatever it likes and read
 * `json()`, `formData()`, `text()` or `arrayBuffer()` later. Server actions are not affected (Next
 * pipes their body into its parser before any I/O) and do not need this.
 *
 * Because the body is read before the handler's own checks (secrets, sign-in), every route gets a size
 * cap: `maxBytes` (default 60 MB, the middleware's own limit). Give routes that only take small bodies
 * a small cap. A body over the cap gets 413 without being read further; an upload the client drops
 * gets 400.
 */
export const DEFAULT_MAX_BODY_BYTES = 60 * 1024 * 1024;

export type BufferedBodyOptions = { maxBytes?: number };

export function withBufferedBody<Rest extends unknown[]>(
  handler: (request: NextRequest, ...rest: Rest) => Response | Promise<Response>,
  options: BufferedBodyOptions = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request: Request, ...rest: Rest) => {
    const buffered = await bufferRequestBody(request, options.maxBytes ?? DEFAULT_MAX_BODY_BYTES);
    if (buffered instanceof Response) return buffered;
    return handler(buffered, ...rest);
  };
}

const tooLarge = (maxBytes: number) =>
  Response.json({ error: `The request body is too large (${Math.round(maxBytes / 1024)} KB max).` }, { status: 413 });

/**
 * Reads `request`'s body now (up to `maxBytes`) and returns a request with the same url, method, headers
 * and signal, backed by the bytes read. Returns a 413 or 400 response instead when the body is too large
 * or could not be read.
 */
export async function bufferRequestBody(request: Request, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<NextRequest | Response> {
  const method = request.method.toUpperCase();
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge(maxBytes);
  let body: Uint8Array<ArrayBuffer> | null = null;
  if (method !== "GET" && method !== "HEAD" && request.body) {
    // Start reading synchronously: no await may come before this line.
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return tooLarge(maxBytes);
        }
        chunks.push(value);
      }
    } catch {
      return Response.json({ error: "Could not read the request body. Try again." }, { status: 400 });
    }
    if (size > 0) {
      body = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
    }
  }
  const headers = new Headers(request.headers);
  // The body is now a plain buffer: let the new request compute its own length.
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  return new NextRequest(request.url, { method, headers, signal: request.signal, body });
}
