import { cookies } from "next/headers";
import { ALL_BRANDS_COOKIE } from "@/features/calendar/scope";

/**
 * The Calendar's brand switch: ?all=1 shows every brand of the organization, ?all=0 the current brand only. Goes back
 * to the Calendar page it came from (the Referer, when it is one of this site's /editorial pages).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const all = url.searchParams.get("all") === "1";
  const jar = await cookies();
  if (all) jar.set(ALL_BRANDS_COOKIE, "1", { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  else jar.set(ALL_BRANDS_COOKIE, "", { path: "/", maxAge: 0 });
  let back = "/editorial";
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const from = new URL(referer);
      if (from.host === request.headers.get("host") && /^\/editorial(\/|$)/.test(from.pathname) && !from.pathname.startsWith("/editorial/scope")) {
        // Old notices and errors do not follow.
        from.searchParams.delete("notice");
        from.searchParams.delete("error");
        back = `${from.pathname}${from.search}`;
      }
    } catch {
      // Not a URL: back to the list.
    }
  }
  return new Response(null, { status: 303, headers: { Location: back, "cache-control": "private, no-store" } });
}
