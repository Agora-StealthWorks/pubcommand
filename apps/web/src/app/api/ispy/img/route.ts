import { guardedFetch } from "../../../../../../../modules/intel/index";
import { verifyImageUrl } from "@/features/ispy/email-view";
import { fetchOnce, resolveHost } from "@/features/intel/net";

const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|bmp|avif|svg\+xml)$/i;

function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && b[8] === 0x61 && b[9] === 0x76 && b[10] === 0x69 && b[11] === 0x66) return "image/avif";
  return null;
}

/**
 * iSpy's image proxy for the email reader: signed URLs only, every hop SSRF-checked,
 * images only, 5 MB at most. Publishers see PubCommand, never the reader.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const target = url.searchParams.get("u") ?? "";
  const signature = url.searchParams.get("s") ?? "";
  if (!target || !signature || !verifyImageUrl(target, signature)) return new Response("Not found", { status: 404 });
  const res = await guardedFetch(target, { fetchOnce, resolve: resolveHost }, { maxBytes: 5 * 1024 * 1024, timeoutMs: 12_000, maxRedirects: 5 });
  if (!res.ok || res.status >= 400) return new Response("Image unavailable", { status: 404 });
  const declared = res.contentType.split(";")[0]!.trim();
  // Many image hosts (S3 buckets especially) label images "binary/octet-stream" or nothing at
  // all, so the bytes decide when the header does not say image.
  const type = IMAGE_TYPES.test(declared) ? declared : sniffImageType(res.body);
  if (!type || res.truncated) return new Response("Not an image", { status: 415 });
  const headers: Record<string, string> = { "content-type": type, "cache-control": "public, max-age=86400, immutable", "x-content-type-options": "nosniff" };
  if (type.includes("svg")) headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  return new Response(Buffer.from(res.body), { status: 200, headers });
}
