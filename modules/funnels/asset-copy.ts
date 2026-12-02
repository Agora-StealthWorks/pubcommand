/**
 * Copying a funnel's uploaded images. PURE.
 *
 * Uploaded images (logos, thumbnails, block and package images, host photos…)
 * belong to one funnel: `/l/<slug>/asset/<id>` only serves an image the funnel
 * owns. So a copy of a funnel needs its own copy of every image it uses, and
 * every reference to an old image id (in columns, design / block JSON and
 * rich text) swapped for the new id. Ids are UUIDs, so a plain text swap is safe.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** The image ids (from `candidates`) that appear anywhere in `values`. */
export function usedAssetIds(values: readonly unknown[], candidates: Iterable<string>): string[] {
  const found = new Set<string>();
  const text = JSON.stringify(values);
  for (const match of text.matchAll(UUID)) found.add(match[0].toLowerCase());
  return [...candidates].filter((id) => found.has(id.toLowerCase()));
}

/**
 * `value` with every old image id replaced by its copy, and image paths of the
 * old funnel (`/l/<fromSlug>/asset|thumb|logo/…`) moved to the new slug.
 * Objects and arrays are copied; other values are returned as they are.
 */
export function remapAssetRefs<T>(value: T, map: ReadonlyMap<string, string>, fromSlug?: string, toSlug?: string): T {
  const swap = (text: string): string => {
    let out = map.size ? text.replace(UUID, (id) => map.get(id.toLowerCase()) ?? map.get(id) ?? id) : text;
    if (fromSlug && toSlug && fromSlug !== toSlug) out = out.split(`/l/${fromSlug}/`).join(`/l/${toSlug}/`);
    return out;
  };
  const walk = (input: unknown): unknown => {
    if (typeof input === "string") return swap(input);
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === "object" && !(input instanceof Date) && !(input instanceof Uint8Array)) {
      return Object.fromEntries(Object.entries(input as Record<string, unknown>).map(([key, item]) => [key, walk(item)]));
    }
    return input;
  };
  return walk(value) as T;
}
