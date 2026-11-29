/** Display helpers shared by the server page and the browser (no Node imports here). */

/** "XAI" + "McCall Innovation Report" → "XAI · McCall Innovation Report" (no repeat when the name already starts with the code). */
export function pubLabel(code: string, name: string): string {
  if (!code) return name || "—";
  if (!name || name === code) return code;
  return name.toUpperCase().startsWith(code.toUpperCase()) ? name : `${code} · ${name}`;
}

export function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Average order value in cents, or null with no orders. */
export function aovCents(revenueCents: number, orders: number): number | null {
  return orders > 0 ? Math.round(revenueCents / orders) : null;
}
