/**
 * The name a captured promo (VidRipper / Intel video, Intel email, iSpy Send to Promo Analyzer) gets in the Promo
 * Analyzer (Stephen, 2 Dec 2026: "use the creative code (default if provided) or require some type of promo name.
 * Don't default to the headline"). In order: its creative code; else a name a person gave it; else none, and the
 * capture is not sent until someone names it or adds its creative code. A typed name that is just the capture's
 * headline (VidRipper used to fill the name with the headline) does not count. Pure: safe for client components.
 */

/** Shown on a capture page (and returned by the send) when the capture has neither a creative code nor a name. */
export const NAME_NEEDED = "Name this promo (or add its creative code) to send it to the Promo Analyzer.";

const norm = (value: string | null | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

/** True when two texts are the same apart from case and spacing. */
export const sameText = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = norm(a).toLowerCase();
  return x.length > 0 && x === norm(b).toLowerCase();
};

/**
 * A name a person gave the capture: the typed name, unless it is empty or just the headline (or one of the other
 * machine-made titles passed in `notNames`). Null otherwise.
 */
export function typedPromoName(promoName: string | null | undefined, notNames: (string | null | undefined)[] = []): string | null {
  const name = norm(promoName);
  if (!name) return null;
  return notNames.some((other) => sameText(name, other)) ? null : name;
}

/**
 * The promo's title: the creative code when there is one, else the name a person gave it (never the headline), else
 * null (do not create the promo; show NAME_NEEDED). At most 200 characters.
 */
export function capturePromoTitle(input: { creativeCode?: string | null; promoName?: string | null; headline?: string | null; notNames?: (string | null | undefined)[] }): string | null {
  const code = norm(input.creativeCode);
  if (code) return code.slice(0, 200);
  return typedPromoName(input.promoName, [input.headline, ...(input.notNames ?? [])])?.slice(0, 200) ?? null;
}
