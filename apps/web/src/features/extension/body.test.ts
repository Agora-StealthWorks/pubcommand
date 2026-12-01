import { describe, expect, it, vi } from "vitest";
import { incompleteCaptureError, parseExtensionBody, readExtensionBody } from "./body";

function post(body: string, contentLength?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (contentLength !== undefined) headers["content-length"] = contentLength;
  return new Request("https://app.pubcommand.test/api/extension/vidripper/capture", { method: "POST", headers, body });
}

describe("extension request body", () => {
  it("parses a whole JSON object and counts its bytes", () => {
    const text = JSON.stringify({ creativeCode: "IMCBLACK26 - 1", pageUrl: "https://example.com/é" });
    const result = parseExtensionBody(text, Buffer.byteLength(text));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creativeCode).toBe("IMCBLACK26 - 1");
    expect(result.bytes).toBe(Buffer.byteLength(text));
  });

  it("answers a cut-off body with how much arrived, not 'Send JSON.'", () => {
    const whole = JSON.stringify({ creativeCode: "IMCBLACK26 - 1", screenshot: `data:image/jpeg;base64,${"A".repeat(5000)}` });
    const cut = whole.slice(0, 1200);
    const result = parseExtensionBody(cut, whole.length);
    expect(result).toMatchObject({ ok: false, bytes: 1200, declared: whole.length, error: incompleteCaptureError(1200) });
    expect(incompleteCaptureError(1200)).toBe("The capture arrived incomplete (1200 bytes). Try again, or paste the page link instead.");
  });

  it("refuses empty bodies and JSON that is not an object", () => {
    for (const text of ["", "null", "[1,2]", "\"text\"", "42"]) expect(parseExtensionBody(text, null).ok).toBe(false);
  });

  it("reads a request once and logs only the sizes", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const text = JSON.stringify({ screenshot: `data:image/jpeg;base64,${"B".repeat(3 * 1024 * 1024)}` });
    const ok = await readExtensionBody(post(text), "test");
    expect(ok.ok).toBe(true);
    expect(ok.bytes).toBe(text.length);
    const broken = await readExtensionBody(post('{"creativeCode":"IMC'), "test");
    expect(broken).toMatchObject({ ok: false, bytes: 20 });
    const logged = [...info.mock.calls, ...warn.mock.calls].map((call) => String(call[0]));
    expect(logged.some((line) => line.includes("received 20 bytes"))).toBe(true);
    expect(logged.every((line) => !line.includes("IMC") && !line.includes("BBBB"))).toBe(true);
    info.mockRestore();
    warn.mockRestore();
  });
});
