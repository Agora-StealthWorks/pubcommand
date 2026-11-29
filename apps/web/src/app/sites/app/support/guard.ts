import { buildSiteUrl } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { viewerAudiences } from "@/features/platform-support/data";
import { readSession, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

/** app.<root>/support is for any signed-in person; signed-out visitors go to the login page and come back. */
export async function supportReader() {
  const auth = await readSession();
  const request = await currentRequest();
  if (!auth.user) {
    const next = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: request.pathname, search: request.search });
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login", search: `?next=${encodeURIComponent(next)}` }));
  }
  const audiences = await viewerAudiences(auth.user.id);
  const home = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/" });
  return { user: auth.user, audiences, home };
}
