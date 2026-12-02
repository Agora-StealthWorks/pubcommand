/**
 * The chart fonts: which families exist, which weights (and italics) are bundled in modules/charts/fonts,
 * and the file for each. Pure data, shared by the renderer (measuring), the editor (pickers), the browser
 * preview (@font-face) and every export (PNG/JPG through resvg, PDF/AI through pdfkit, SVG + fonts).
 * All files are SIL Open Font License (fonts/OFL-LICENSE.txt).
 */

export const FONT_FAMILIES = ["Inter", "Open Sans", "Barlow Condensed", "Archivo Black", "Roboto Condensed", "Montserrat", "Oswald", "Permanent Marker"] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];

/** Weight → file. "700i" is the italic file for 700. Italics without a file are slanted by the renderer. */
export const FONT_FILES: Record<FontFamily, Record<string, string>> = {
  Inter: {
    "400": "Inter-Regular.otf",
    "600": "Inter-SemiBold.otf",
    "700": "Inter-Bold.otf",
    "800": "Inter-ExtraBold.otf",
    "700i": "Inter_700Bold_Italic.ttf",
    "800i": "Inter_800ExtraBold_Italic.ttf",
  },
  "Open Sans": {
    "400": "OpenSans_400Regular.ttf",
    "600": "OpenSans_600SemiBold.ttf",
    "700": "OpenSans_700Bold.ttf",
    "800": "OpenSans_800ExtraBold.ttf",
    "700i": "OpenSans_700Bold_Italic.ttf",
    "800i": "OpenSans_800ExtraBold_Italic.ttf",
  },
  "Barlow Condensed": {
    "500": "BarlowCondensed_500Medium.ttf",
    "600": "BarlowCondensed_600SemiBold.ttf",
    "700": "BarlowCondensed_700Bold.ttf",
    "700i": "BarlowCondensed_700Bold_Italic.ttf",
  },
  "Archivo Black": { "400": "ArchivoBlack_400Regular.ttf" },
  "Roboto Condensed": { "400": "RobotoCondensed_400Regular.ttf", "700": "RobotoCondensed_700Bold.ttf" },
  Montserrat: {
    "500": "Montserrat_500Medium.ttf",
    "700": "Montserrat_700Bold.ttf",
    "800": "Montserrat_800ExtraBold.ttf",
    "900": "Montserrat_900Black.ttf",
    "800i": "Montserrat_800ExtraBold_Italic.ttf",
    "900i": "Montserrat_900Black_Italic.ttf",
  },
  Oswald: { "500": "Oswald_500Medium.ttf", "700": "Oswald_700Bold.ttf" },
  "Permanent Marker": { "400": "PermanentMarker_400Regular.ttf" },
};

export function isFontFamily(value: unknown): value is FontFamily {
  return typeof value === "string" && (FONT_FAMILIES as readonly string[]).includes(value);
}

/** The bundled weights of a family, ascending. */
export function familyWeights(family: FontFamily): number[] {
  return Object.keys(FONT_FILES[family])
    .filter((key) => /^\d+$/.test(key))
    .map(Number)
    .sort((a, b) => a - b);
}

/** The nearest bundled weight (ties go to the heavier one). */
export function snapWeight(family: FontFamily, weight: number): number {
  return familyWeights(family).reduce((best, w) => (Math.abs(w - weight) <= Math.abs(best - weight) ? w : best));
}

/** True when the family ships a real italic file for this (snapped) weight. */
export function hasItalicFile(family: FontFamily, weight: number): boolean {
  return Boolean(FONT_FILES[family][`${snapWeight(family, weight)}i`]);
}

/** The file that draws this family / weight / style (italic falls back to the upright file). */
export function fontFileFor(family: FontFamily, weight: number, italic = false): string {
  const w = snapWeight(family, weight);
  const files = FONT_FILES[family];
  return (italic ? files[`${w}i`] : undefined) ?? (files[String(w)] as string);
}

export const ALL_FONT_FILES: readonly string[] = [...new Set(Object.values(FONT_FILES).flatMap((files) => Object.values(files)))];

/** CSS font-family for SVG text: the family first, Inter for anything it lacks. */
export function fontStack(family: FontFamily = "Inter"): string {
  return family === "Inter" ? "Inter, Arial, Helvetica, sans-serif" : `${family}, Inter, Arial, Helvetica, sans-serif`;
}

/** The family named first in an SVG font-family attribute. */
export function familyOf(fontFamilyAttr: string): FontFamily {
  const first = fontFamilyAttr.split(",")[0]?.trim().replace(/^['"]|['"]$/g, "") ?? "";
  return isFontFamily(first) ? first : "Inter";
}

/** @font-face rules for the browser preview; `base` serves the files by name. */
export function fontFaceCss(base: string): string {
  return FONT_FAMILIES.flatMap((family) =>
    Object.entries(FONT_FILES[family]).map(([key, file]) => {
      const italic = key.endsWith("i");
      const format = file.endsWith(".otf") ? "opentype" : "truetype";
      return `@font-face{font-family:"${family}";font-weight:${parseInt(key, 10)};font-style:${italic ? "italic" : "normal"};font-display:swap;src:url(${base}/${file}) format("${format}")}`;
    }),
  ).join("");
}
