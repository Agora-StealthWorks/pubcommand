"use server";

import { reportingAccess } from "./org-access";
import { GROUPS, parseView, salesBreakdown, type BreakdownRow, type Group } from "./queries";

/** An expanded row of the organization's Sales report: always limited to its own publications' sales. */
export async function orgReportingBreakdown(query: string, group: Group, key: string): Promise<BreakdownRow[]> {
  const access = await reportingAccess();
  if (!access.ok) throw new Error(access.error);
  const params: Record<string, string[]> = {};
  for (const [name, value] of new URLSearchParams(query.slice(0, 20_000))) (params[name] ??= []).push(value);
  const view = parseView(params);
  view.filters.orgId = access.organizationId;
  return salesBreakdown(view.filters, GROUPS.some((g) => g.key === group) ? group : "creative", String(key).slice(0, 300));
}
