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
 * `modules`/`features` code that receives the request from a wrapped route can read it at any time.
 */
export function withBufferedBody<Rest extends unknown[]>(
  handler: (request: NextRequest, ...rest: Rest) => Response | Promise<Response>,
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request: Request, ...rest: Rest) => handler(await bufferRequestBody(request), ...rest);
}

/** Reads `request`'s body now and returns a request with the same url, method, headers and signal, backed by the bytes read. */
export async function bufferRequestBody(request: Request): Promise<NextRequest> {
  const method = request.method.toUpperCase();
  // Start reading synchronously: no await may come before this line.
  const body = method === "GET" || method === "HEAD" || !request.body ? null : await request.arrayBuffer();
  return new NextRequest(request.url, {
    method,
    headers: request.headers,
    signal: request.signal,
    body: body && body.byteLength > 0 ? body : null,
  });
}
