import { reportingAccess } from "../reporting/org-access";
import type { MarketKey } from "../reporting/view-options";

export type SendStatsAccess = { ok: true; market: MarketKey } | { ok: false; reason: string };

/**
 * Calendar send stats, Analytics and What's Working read Reporting's mailing data, so they follow Reporting's access
 * rules (`reportingAccess()`: the organization has Reporting, the person has `reporting.read`, the brand is a finance
 * or health brand) and its market (an organization sees only its own market's sends).
 */
export async function sendStatsAccess(slug?: string): Promise<SendStatsAccess> {
  const access = await reportingAccess(slug);
  return access.ok ? { ok: true, market: access.market } : { ok: false, reason: access.error };
}
