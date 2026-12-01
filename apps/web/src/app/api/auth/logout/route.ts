import { NextResponse } from "next/server";
import { logoutCurrent, rootDomain } from "@/lib/auth";
import { buildSiteUrl } from "@pubcommand/core";
import { withBufferedBody } from "@/lib/buffered-body";

async function handlePost(request: Request) {
  await logoutCurrent();
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost:3000").split(",")[0]!.trim();
  return NextResponse.redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: host, site: { kind: "marketing" }, pathname: "/" }));
}

export const POST = withBufferedBody(handlePost, { maxBytes: 64 * 1024 });
