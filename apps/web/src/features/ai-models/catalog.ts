import { listOpenRouterModels, type OpenRouterModel } from "@pubcommand/ai";
import type { CatalogModel } from "./pricing";

export { estimateCost, type CatalogModel } from "./pricing";

/** anthropic/claude-opus-5.5 → claude-opus-5-5 (the reverse of providerModel). Other ids are unchanged. */
export function shortModelId(openRouterId: string): string {
  const m = /^anthropic\/(claude-[a-z]+-\d+)(?:\.(\d+))?$/.exec(openRouterId);
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]!) : openRouterId;
}

const VENDOR_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "x-ai": "xAI",
  "meta-llama": "Meta",
  meta: "Meta",
  mistralai: "Mistral",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  "z-ai": "Z.ai",
  moonshotai: "Moonshot",
  amazon: "Amazon",
  nvidia: "NVIDIA",
};

export function toCatalog(models: OpenRouterModel[]): CatalogModel[] {
  const out = models
    .filter((m) => m.textOut !== false && !m.id.endsWith(":batch") && !m.id.startsWith("openrouter/"))
    .map((m): CatalogModel => {
      const vendorKey = m.id.split("/")[0] ?? "";
      return {
        id: shortModelId(m.id),
        name: m.name.replace(/^[^:]+:\s*/, ""),
        vendor: VENDOR_NAMES[vendorKey] ?? vendorKey,
        inPerM: m.promptPrice * 1_000_000,
        outPerM: m.completionPrice * 1_000_000,
        context: m.contextLength,
        files: Boolean(m.inputs?.includes("file") || m.inputs?.includes("image")),
        json: m.structured,
        claude: vendorKey === "anthropic",
        created: m.created ?? 0,
      };
    });
  // Anthropic first, then the big vendors, newest first inside each.
  const rank = (v: string) => ["Anthropic", "OpenAI", "Google", "xAI", "DeepSeek", "Mistral", "Meta", "Qwen"].indexOf(v);
  return out.sort((a, b) => {
    const ra = rank(a.vendor) < 0 ? 99 : rank(a.vendor);
    const rb = rank(b.vendor) < 0 ? 99 : rank(b.vendor);
    return ra - rb || a.vendor.localeCompare(b.vendor) || b.created - a.created || a.name.localeCompare(b.name);
  });
}

/** The catalog (OpenRouter's list is cached for an hour). Empty when it cannot be read. */
export async function loadCatalog(): Promise<CatalogModel[]> {
  try {
    return toCatalog(await listOpenRouterModels());
  } catch {
    return [];
  }
}
