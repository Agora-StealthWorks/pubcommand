/** Promo visibility: the pure parts (labels, the rule in words), safe for client components. See visibility.ts. */
export type PromoVisibility = "organization" | "all" | "platform";
export const PROMO_VISIBILITIES: readonly PromoVisibility[] = ["organization", "all", "platform"];

export const VISIBILITY_LABEL: Record<PromoVisibility, string> = {
  organization: "Organization only",
  all: "All organizations",
  platform: "Platform admins only",
};

/** The rule in plain words (console Sharing page, organization Settings, docs). */
export const VISIBILITY_RULE =
  "By default a promo with a creative code, a promo captured from a public mailing (VidRipper, Intel or iSpy), or a promo from a publisher that is not on PubCommand, is shown to all organizations; a promo of a PubCommand organization's publication without a creative code stays with its organization. Platform admins can change each promo.";

export const isVisibility = (value: unknown): value is PromoVisibility => typeof value === "string" && (PROMO_VISIBILITIES as readonly string[]).includes(value);

export type VisibilityState = {
  /** The visibility in effect. */
  value: PromoVisibility;
  /** default: computed (no staff choice); staff: set by a platform admin. */
  source: "default" | "staff";
  /** What the default would be (shown as "(default)" and on "Reset to default"). */
  defaultValue: PromoVisibility;
};

