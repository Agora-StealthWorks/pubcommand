import { buildSiteUrl } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

/**
 * Your account moved to Your settings on the app host (app.<root>/account), one page for every
 * organization and the platform console. Old links (and invite links that ask a new member to
 * set a password, ?welcome=1) land there.
 */
export default async function AccountRedirect({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; welcome?: string }> }) {
  const query = await searchParams;
  const request = await currentRequest();
  const params = new URLSearchParams();
  if (query.welcome) params.set("welcome", "1");
  if (query.error) params.set("error", query.error);
  if (query.notice) params.set("notice", query.notice);
  const search = params.toString();
  redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/account", ...(search ? { search: `?${search}` } : {}) }));
}
