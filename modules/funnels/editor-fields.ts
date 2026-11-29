/**
 * Unknown-field check for the funnel editors (agents' save_funnel_editor). PURE.
 * The editors keep only fields they know, so a misspelt one ("priceSzie") would vanish
 * silently; this lists them so the caller can say so.
 */
import { BLOCK_DEFAULTS, DEFAULT_STYLE, isBlockType } from "./blocks";
import { DEFAULT_DESIGN } from "./design";

const DESIGN_TOP = ["design", "logoAssetId", "logoUrl", "companyName", "privacyUrl", "termsUrl", "footerHtml", "formThemeId"];
const PART_TOP: Record<string, string[]> = { design: DESIGN_TOP, home: ["blocks", "shell", "title"], offer: ["blocks"] };
/** List fields whose rows have their own known keys. */
const ROW_KEYS: Record<string, Record<string, string[]>> = {
  logos: { items: ["assetId", "src", "alt"] },
};

function isObj(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function rowKeys(type: string, field: string): string[] | null {
  const fixed = ROW_KEYS[type]?.[field];
  if (fixed) return fixed;
  const defaults = (BLOCK_DEFAULTS as Record<string, Record<string, unknown>>)[type]?.[field];
  return Array.isArray(defaults) && isObj(defaults[0]) ? Object.keys(defaults[0]) : null;
}

export function unknownEditorFields(part: string, data: unknown): string[] {
  const out: string[] = [];
  if (!isObj(data)) return out;
  const top = PART_TOP[part];
  if (!top) return out;
  for (const key of Object.keys(data)) if (!top.includes(key)) out.push(`"${key}"`);
  if (part === "design" && isObj(data.design)) {
    const sections = DEFAULT_DESIGN as unknown as Record<string, unknown>;
    for (const [section, value] of Object.entries(data.design)) {
      if (!(section in sections)) {
        out.push(`design."${section}"`);
        continue;
      }
      const known = sections[section];
      if (isObj(value) && isObj(known)) for (const key of Object.keys(value)) if (!(key in known)) out.push(`design.${section}."${key}"`);
    }
  }
  if ((part === "home" || part === "offer") && Array.isArray(data.blocks)) {
    data.blocks.forEach((raw, index) => {
      if (!isObj(raw)) return;
      const type = raw.type;
      if (!isBlockType(type)) {
        out.push(`blocks[${index}] has an unknown type "${String(type)}"`);
        return;
      }
      const known = new Set(["id", "type", "style", ...Object.keys(BLOCK_DEFAULTS[type])]);
      for (const key of Object.keys(raw)) if (!known.has(key)) out.push(`blocks[${index}] (${type})."${key}"`);
      if (isObj(raw.style)) for (const key of Object.keys(raw.style)) if (!(key in DEFAULT_STYLE)) out.push(`blocks[${index}] (${type}).style."${key}"`);
      for (const [field, value] of Object.entries(raw)) {
        if (!Array.isArray(value)) continue;
        const keys = rowKeys(type, field);
        if (!keys) continue;
        value.forEach((row, at) => {
          if (isObj(row)) for (const key of Object.keys(row)) if (!keys.includes(key)) out.push(`blocks[${index}] (${type}).${field}[${at}]."${key}"`);
        });
      }
    });
  }
  return out;
}
