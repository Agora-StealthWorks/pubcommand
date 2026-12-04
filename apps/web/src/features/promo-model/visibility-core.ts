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

/** Said when someone tries to change a draft promo's visibility. */
export const DRAFT_VISIBILITY_REFUSAL = "This promo is a draft of a promo project: it stays Organization only until it goes live, so its visibility cannot be changed yet.";

export const isVisibility = (value: unknown): value is PromoVisibility => typeof value === "string" && (PROMO_VISIBILITIES as readonly string[]).includes(value);

export type VisibilityState = {
  /** The visibility in effect. */
  value: PromoVisibility;
  /**
   * default: computed (no staff choice); staff: set by a platform admin; draft: a draft promo (a promo project's promo
   * before launch), always "Organization only" until it goes live, and not changeable.
   */
  source: "default" | "staff" | "draft";
  /** What the default would be (shown as "(default)" and on "Reset to default"). */
  defaultValue: PromoVisibility;
};

