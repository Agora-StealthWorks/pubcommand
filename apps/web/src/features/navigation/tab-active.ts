import { activeSubHref, underPath } from "./org-nav-items";

/**
 * Which page tab is highlighted. Tabs inside a layout must decide this in the browser (TabLink, usePathname):
 * a Next.js layout is not re-rendered when someone moves between its pages, so a tab computed from the
 * layout's request kept the first page highlighted (Reporting showed "Sales" on Pub Size).
 */
export type TabRule = {
  /** The tab's link. Its query string is ignored for path matching; use `query` to match on it. */
  href: string;
  /** Every tab in the same bar: the one whose href (or `match` prefix) is the longest match wins. */
  group?: readonly { href: string; match?: readonly string[] }[];
  /** Extra path prefixes that also count as this tab (when there is no group). */
  match?: readonly string[];
  /** Only this exact path, not the pages under it. */
  exact?: boolean;
  /** Query params that must have these values (null = absent). */
  query?: Readonly<Record<string, string | null>>;
};

/** The path as the app's routes see it: rewritten /sites/... prefixes and a trailing slash removed. */
export function appPath(pathname: string): string {
  const tail = pathname.replace(/^\/sites\/(?:org\/[^/]+|admin|app|marketing|public)(?=\/|$)/, "");
  const path = tail.length > 1 ? tail.replace(/\/+$/, "") : tail;
  return path || "/";
}

export function tabActive(pathname: string, search: URLSearchParams | null, rule: TabRule): boolean {
  const path = appPath(pathname);
  const hrefPath = rule.href.split("?")[0] || "/";
  const pathActive = rule.exact
    ? path === hrefPath
    : rule.group
      ? activeSubHref(rule.group.map((tab) => ({ ...tab, href: tab.href.split("?")[0] || "/" })), path) === hrefPath
      : [hrefPath, ...(rule.match ?? [])].some((prefix) => underPath(path, prefix));
  if (!pathActive) return false;
  for (const [key, value] of Object.entries(rule.query ?? {})) {
    if ((search?.get(key) || null) !== value) return false;
  }
  return true;
}
