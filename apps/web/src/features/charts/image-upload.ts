/**
 * Images for charts (logos, badges). The server stores and renders only PNG and JPEG (the exports rasterize
 * with resvg and embed into PDF), so the browser turns any other image it can open (SVG, WebP, GIF, AVIF, BMP)
 * into a PNG first, keeping transparency. SVG logos are drawn large so they stay sharp on a 4000 px chart.
 */

/** File types the picker offers. Anything the browser can draw is accepted and converted. */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/svg+xml,image/webp,image/gif,image/avif,image/bmp,.svg";

/** Longest side a converted image is drawn at. */
const SVG_LONG_SIDE = 2000;
const MAX_LONG_SIDE = 4000;
/** The server keeps images up to 5 MB. */
const MAX_BYTES = 5 * 1024 * 1024;

export function isStoredType(type: string): boolean {
  return type === "image/png" || type === "image/jpeg";
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(svg|png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name);
}

/** The size to draw an image at: SVGs (often 0 or tiny intrinsic sizes) are drawn large; nothing past 4000 px. */
export function drawSize(width: number, height: number, isSvg: boolean): { width: number; height: number } {
  const w = width > 0 ? width : 300;
  const h = height > 0 ? height : 150;
  const long = Math.max(w, h);
  const target = isSvg ? SVG_LONG_SIDE : Math.min(long, MAX_LONG_SIDE);
  const k = target / long;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("unreadable"));
    img.src = url;
  });
}

/** An SVG's own aspect from its viewBox or width/height, for SVGs the browser reports as 0 × 0. */
async function svgAspect(file: File): Promise<number | null> {
  const text = await file.text();
  const viewBox = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (viewBox) {
    const w = Number(viewBox[1]);
    const h = Number(viewBox[2]);
    if (w > 0 && h > 0) return w / h;
  }
  const w = Number(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(text)?.[1]);
  const h = Number(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(text)?.[1]);
  return w > 0 && h > 0 ? w / h : null;
}

/**
 * A PNG or JPEG ready to upload. PNG and JPEG pass through; anything else is drawn onto a transparent
 * canvas and saved as PNG. Returns an error message when the browser cannot open the file.
 */
export async function toUploadable(file: File): Promise<{ ok: true; file: File } | { ok: false; error: string }> {
  if (isStoredType(file.type)) return { ok: true, file };
  if (!isImageFile(file)) return { ok: false, error: "That file is not an image. Use a PNG, JPG, SVG, WebP or GIF." };
  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  const url = URL.createObjectURL(isSvg && !file.type ? new Blob([await file.text()], { type: "image/svg+xml" }) : file);
  try {
    const img = await loadImage(url);
    let width = img.naturalWidth;
    let height = img.naturalHeight;
    if (isSvg) {
      const aspect = await svgAspect(file);
      if (aspect) {
        width = 1000 * aspect;
        height = 1000;
      }
    }
    // Drawn smaller until the PNG fits the 5 MB limit (a photo saved as WebP can grow a lot as a PNG).
    let size = drawSize(width, height, isSvg);
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { ok: false, error: "This browser cannot convert that image. Save it as a PNG and try again." };
      ctx.drawImage(img, 0, 0, size.width, size.height);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob || blob.size <= MAX_BYTES) break;
      size = { width: Math.max(1, Math.round(size.width * 0.7)), height: Math.max(1, Math.round(size.height * 0.7)) };
    }
    if (!blob) return { ok: false, error: "This browser cannot convert that image. Save it as a PNG and try again." };
    if (blob.size > MAX_BYTES) return { ok: false, error: "That image is too big once converted. Save it as a JPG or a smaller PNG (5 MB or less) and try again." };
    const name = `${file.name.replace(/\.[a-z0-9]+$/i, "") || "image"}.png`;
    return { ok: true, file: new File([blob], name, { type: "image/png" }) };
  } catch {
    return { ok: false, error: "That image could not be opened. Use a PNG, JPG, SVG, WebP or GIF." };
  } finally {
    URL.revokeObjectURL(url);
  }
}
