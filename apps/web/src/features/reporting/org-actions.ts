"use server";

import { reportingAccess } from "./org-access";
import { GROUPS, parseView, salesBreakdown, type BreakdownRow, type Group } from "./queries";

/** An expanded row of the Sales report in the Reporting app (every organization's sales, like the console). */
export async function orgReportingBreakdown(query: string, group: Group, key: string): Promise<BreakdownRow[]> {
  const access = await reportingAccess();
  if (!access.ok) throw new Error(access.error);
  const params: Record<string, string[]> = {};
  for (const [name, value] of new URLSearchParams(query.slice(0, 20_000))) (params[name] ??= []).push(value);
  const view = parseView(params, new Date(), access.market);
  return salesBreakdown(view.filters, GROUPS.some((g) => g.key === group) ? group : "creative", String(key).slice(0, 300));
}
