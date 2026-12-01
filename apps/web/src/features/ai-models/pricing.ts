/** Model prices and cost estimates. No server imports, so the browser (Compare models) uses the same code. */

/**
 * The models the AI Models pages offer: every text model on OpenRouter (batch variants left out), with its price.
 * Claude models use PubCommand's short names (claude-sonnet-5-5), which work on every provider.
 */
export type CatalogModel = {
  /** What is saved and sent: a Claude short name, or the OpenRouter id (google/…, openai/…). */
  id: string;
  name: string;
  vendor: string;
  /** Dollars per million tokens. */
  inPerM: number;
  outPerM: number;
  context: number;
  /** Reads PDFs/images. */
  files: boolean;
  /** Takes a strict JSON schema (answers that must be JSON are most reliable). */
  json: boolean;
  claude: boolean;
  created: number;
};

/** Estimated dollars for one request of a feature on a model, from the feature's average tokens. */
export function estimateCost(model: Pick<CatalogModel, "inPerM" | "outPerM"> | undefined, avgIn: number, avgOut: number): number | null {
  if (!model || (!avgIn && !avgOut)) return null;
  return (avgIn * model.inPerM + avgOut * model.outPerM) / 1_000_000;
}
