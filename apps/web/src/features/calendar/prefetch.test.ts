import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPrefetchRequest } from "./prefetch";

describe("prefetch requests never switch the brand", () => {
  it("spots Next.js and browser prefetches", () => {
    expect(isPrefetchRequest(new Headers({ "Next-Router-Prefetch": "1" }))).toBe(true);
    expect(isPrefetchRequest(new Headers({ Purpose: "prefetch" }))).toBe(true);
    expect(isPrefetchRequest(new Headers({ "Sec-Purpose": "prefetch;prerender" }))).toBe(true);
    expect(isPrefetchRequest(new Headers({ "Sec-Purpose": "prefetch" }))).toBe(true);
    expect(isPrefetchRequest(new Headers())).toBe(false);
    expect(isPrefetchRequest(new Headers({ Accept: "text/html" }))).toBe(false);
  });

  it("/editorial/open checks for a prefetch before it sets the brand cookie", () => {
    const route = readFileSync(new URL("../../app/sites/org/[slug]/editorial/open/route.ts", import.meta.url), "utf8");
    const check = route.indexOf("isPrefetchRequest(request.headers)");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(route.indexOf('.set("pc_brand"'));
  });
});
