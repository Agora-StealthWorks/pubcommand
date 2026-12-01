import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { bufferRequestBody, withBufferedBody } from "@/lib/buffered-body";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A request whose body arrives in chunks over time, like a slow upload. */
function slowRequest(bytes: Uint8Array, init: { contentType: string; chunk?: number; delayMs?: number }): Request {
  const chunk = init.chunk ?? 4096;
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (offset >= bytes.length) return controller.close();
      await sleep(init.delayMs ?? 1);
      controller.enqueue(bytes.subarray(offset, offset + chunk));
      offset += chunk;
    },
  });
  return new Request("https://acme.example.com/f/signup/submit?x=1", {
    method: "POST",
    headers: { "content-type": init.contentType, "x-pc-site": "org" },
    body,
    duplex: "half",
  } as RequestInit);
}

describe("withBufferedBody", () => {
  it("hands the handler the whole JSON body even when it awaits first", async () => {
    const payload = { text: "x".repeat(200_000) };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const handler = withBufferedBody(async (request: Request, ctx: { params: Promise<{ slug: string }> }) => {
      await sleep(20); // a token or DB check before the body is read
      const body = (await request.json()) as typeof payload;
      return Response.json({ slug: (await ctx.params).slug, length: body.text.length });
    });
    const response = await handler(slowRequest(bytes, { contentType: "application/json" }), { params: Promise.resolve({ slug: "acme" }) });
    expect(await response.json()).toEqual({ slug: "acme", length: 200_000 });
  });

  it("keeps multipart uploads intact, with url, method and headers", async () => {
    const file = new Uint8Array(300_000).map((_, i) => i % 251);
    const form = new FormData();
    form.append("name", "Ada");
    form.append("file", new Blob([file]), "photo.png");
    const encoded = new Request("http://n/", { method: "POST", body: form });
    const bytes = new Uint8Array(await encoded.arrayBuffer());
    const request = await bufferRequestBody(slowRequest(bytes, { contentType: encoded.headers.get("content-type")! }));
    if (!(request instanceof NextRequest)) throw new Error("expected a request");
    expect(request.method).toBe("POST");
    expect(request.url).toBe("https://acme.example.com/f/signup/submit?x=1");
    expect(request.headers.get("x-pc-site")).toBe("org");
    expect(request.nextUrl.searchParams.get("x")).toBe("1");
    const parsed = await request.formData();
    expect(parsed.get("name")).toBe("Ada");
    const uploaded = parsed.get("file") as File;
    expect(new Uint8Array(await uploaded.arrayBuffer())).toEqual(file);
  });

  it("passes an empty body through as no body", async () => {
    const request = await bufferRequestBody(new Request("http://n/api/auth/logout", { method: "POST" }));
    if (!(request instanceof NextRequest)) throw new Error("expected a request");
    expect(request.body).toBeNull();
    expect(await request.text()).toBe("");
  });
});

describe("withBufferedBody limits", () => {
  const handler = withBufferedBody(async (request: Request) => Response.json({ length: (await request.arrayBuffer()).byteLength }), { maxBytes: 10_000 });

  it("answers 413 when the declared size is over the cap, before reading", async () => {
    const body = new ReadableStream({ pull: () => undefined }); // never ends: only the header can answer

    const request = new Request("http://n/api/mcp", { method: "POST", headers: { "content-length": "20000" }, body, duplex: "half" } as RequestInit);
    expect((await handler(request)).status).toBe(413);
  });

  it("answers 413 when a body without a length grows over the cap", async () => {
    const response = await handler(slowRequest(new Uint8Array(30_000), { contentType: "application/octet-stream" }));
    expect(response.status).toBe(413);
  });

  it("answers 400 when the upload is dropped part-way", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ > 0) return controller.error(new Error("aborted"));
        controller.enqueue(new Uint8Array(100));
      },
    });
    const response = await handler(new Request("http://n/api/x", { method: "POST", body, duplex: "half" } as RequestInit));
    expect(response.status).toBe(400);
  });

  it("lets a body under the cap through", async () => {
    const response = await handler(slowRequest(new Uint8Array(9_000), { contentType: "application/octet-stream" }));
    expect(await response.json()).toEqual({ length: 9_000 });
  });
});

// The rule (AGENTS.md): every route handler that can receive a body is wrapped, so it never reads a cut-off upload.
describe("route handlers that accept a body", () => {
  const appDir = fileURLToPath(new URL("../../app", import.meta.url));
  const routes: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name === "route.ts") routes.push(path);
    }
  })(appDir);

  // /api/extension/* is outside the middleware matcher, so its body is never swapped (see middleware.ts).
  const checked = routes.filter((path) => !relative(appDir, path).startsWith(join("api", "extension")));

  it("finds the route files", () => {
    expect(checked.length).toBeGreaterThan(20);
  });

  it.each(checked.map((path) => [relative(appDir, path), path]))("%s wraps POST/PUT/PATCH/DELETE in withBufferedBody", (_name, path) => {
    const source = readFileSync(path, "utf8");
    expect(source, "export the handler as `export const POST = withBufferedBody(handlePost)`").not.toMatch(/export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/);
    for (const match of source.matchAll(/export\s+const\s+(POST|PUT|PATCH|DELETE)\s*=\s*([^;\n]*)/g)) {
      expect(match[2], `${match[1]} must be wrapped`).toMatch(/^withBufferedBody\(/);
    }
    // A re-export (`export { POST } from "../other/route"`) is fine only if the file it comes from is a checked route.
    for (const match of source.matchAll(/export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      if (!/\b(POST|PUT|PATCH|DELETE)\b/.test(match[1]!)) continue;
      const target = join(dirname(path), match[2]!.endsWith(".ts") ? match[2]! : `${match[2]}.ts`);
      expect(checked, `${match[2]} must be a checked route file`).toContain(target);
    }
  });
});
