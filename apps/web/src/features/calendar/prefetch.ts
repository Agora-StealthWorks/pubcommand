/**
 * True when the browser or Next.js only prefetches the address (nobody clicked). A GET that changes state, such as
 * /editorial/open switching the current brand, must then do nothing but answer.
 */
export function isPrefetchRequest(headers: Headers): boolean {
  if (headers.get("next-router-prefetch")) return true;
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""} ${headers.get("x-purpose") ?? ""}`.toLowerCase();
  return /\bprefetch\b|\bprerender\b/.test(purpose);
}
