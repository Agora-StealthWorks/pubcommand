/**
 * Why Promo Analyzer is closed for a viewer, in plain words, and where to turn it on. A link is given only when the
 * viewer can make that change (platform staff with platform.modules.manage for the console; org admins for Settings).
 * Pure: promo-analyzer-access.test.ts covers it. context.ts (promoAnalyzerBlock) feeds it the real state.
 */
export type PromoAnalyzerBlock = { message: string; fix: { href: string; label: string } | null };

export type PromoAnalyzerState = {
  organizationName: string;
  /** appAccessSummary("promo-studio", state) plus the organization's own switch (Settings → Apps). */
  app: { globallyDisabled: boolean; allowed: boolean; choice: "PLAN" | "ALLOWED" | "BLOCKED"; orgSwitchedOff: boolean };
  canWrite: boolean;
  links: { consoleApps: string | null; consoleOrg: string | null; settingsApps: string | null; settingsUsers: string | null };
};

export function explainPromoAnalyzerBlock(input: PromoAnalyzerState): PromoAnalyzerBlock | null {
  const { app, links, organizationName: org } = input;
  if (app.globallyDisabled) {
    return {
      message: "Promo Analyzer is switched off for every organization. Platform staff turn it back on in Console → Apps.",
      fix: links.consoleApps ? { href: links.consoleApps, label: "Open Console → Apps" } : null,
    };
  }
  if (!app.allowed) {
    const why = app.choice === "BLOCKED" ? `PubCommand staff have blocked Promo Analyzer for ${org}` : `Promo Analyzer is not on ${org}'s plan`;
    return {
      message: `${why}, so nothing can be sent to it from here. Platform staff turn it on in Console → Organizations → ${org} → Apps (set Promo Analyzer to Allowed).`,
      fix: links.consoleOrg ? { href: links.consoleOrg, label: `Turn Promo Analyzer on for ${org}` } : null,
    };
  }
  if (app.orgSwitchedOff) {
    return {
      message: `Promo Analyzer is switched off in ${org}'s Settings → Apps. An organization admin can switch it on there.`,
      fix: links.settingsApps ? { href: links.settingsApps, label: "Open Settings → Apps" } : null,
    };
  }
  if (!input.canWrite) {
    return {
      message: "You can't create promos in Promo Analyzer (it needs promo.write). An organization admin can give you edit access in Settings → Users.",
      fix: links.settingsUsers ? { href: links.settingsUsers, label: "Open Settings → Users" } : null,
    };
  }
  return null;
}
