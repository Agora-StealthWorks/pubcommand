/** Promo visibility: the pure parts (labels, the rule in words), safe for client components. See visibility.ts. */
export type PromoVisibility = "organization" | "all" | "platform";
export const PROMO_VISIBILITIES: readonly PromoVisibility[] = ["organization", "all", "platform"];

export const VISIBILITY_LABEL: Record<PromoVisibility, string> = {
  organization: "Organization only",
  all: "All organizations",
  platform: "Platform admins only",
};

/** The rule in plain words (docs). */
export const VISIBILITY_RULE = "Every launched promo is shown to every organization, read-only, with its copy and analysis. Only promos that are not launched yet (drafts) stay with their organization.";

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

