/** Sender addresses and domains. Pure. */

/** Split a text area or comma list into clean, unique entries. */
export function parseList(value: string, max = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of value.split(/[\n,;]+/)) {
    const item = piece.trim().replace(/\s+/g, " ");
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item.slice(0, 200));
    if (out.length >= max) break;
  }
  return out;
}

/** "https://www.Example.com/path", "@example.com", "example.com." → "example.com". Empty when not a domain. */
export function normalizeDomain(value: string): string {
  let text = value.trim().toLowerCase();
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^.*@/, "");
  text = text.split(/[/?#:\s]/)[0] ?? "";
  text = text.replace(/^www\./, "").replace(/\.+$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text) ? text : "";
}

export function normalizeAddress(value: string): string {
  const text = value.trim().toLowerCase().replace(/^mailto:/, "").replace(/^<|>$/g, "");
  return /^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text) ? text : "";
}

export function senderDomain(address: string): string {
  return normalizeDomain(address.split("@")[1] ?? "");
}

