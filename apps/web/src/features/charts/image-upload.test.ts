import { describe, expect, it } from "vitest";
import { drawSize, IMAGE_ACCEPT, isImageFile, isStoredType } from "./image-upload";

describe("chart image uploads", () => {
  it("offers logos in every common format, and keeps only PNG and JPEG as they are", () => {
    for (const type of ["image/png", "image/jpeg", "image/svg+xml", "image/webp", "image/gif"]) expect(IMAGE_ACCEPT).toContain(type);
    expect(isStoredType("image/png")).toBe(true);
    expect(isStoredType("image/webp")).toBe(false);
    expect(isImageFile(new File([], "logo.svg"))).toBe(true);
    expect(isImageFile(new File([], "notes.pdf", { type: "application/pdf" }))).toBe(false);
  });

  it("draws SVG logos large and never past 4000 px", () => {
    expect(drawSize(600, 151, true)).toEqual({ width: 2000, height: 503 });
    expect(drawSize(0, 0, true)).toEqual({ width: 2000, height: 1000 });
    expect(drawSize(600, 151, false)).toEqual({ width: 600, height: 151 });
    expect(drawSize(8000, 2000, false)).toEqual({ width: 4000, height: 1000 });
  });
});
