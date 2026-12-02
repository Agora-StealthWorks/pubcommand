/**
 * The organization sidebar's sub-menu logic, kept pure so it can be tested (components/org-nav.tsx and
 * components/sidebar-app.tsx use it).
 */

export type OrgSubNavItem = { label: string; href: string; match?: readonly string[] };

export function underPath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The sub-menu item for this path: the item whose href (or one of its `match` prefixes) is the longest that
 * matches, so /websites/posts/new beats /websites/posts and /promo-studio/copy-lab is Promo Analyzer, not the
 * Promo Directory at /promo-studio. Returns that item's href.
 */
export function activeSubHref(items: readonly Pick<OrgSubNavItem, "href" | "match">[], pathname: string): string | null {
  let best: { href: string; length: number } | null = null;
  for (const item of items) {
    for (const prefix of [item.href, ...(item.match ?? [])]) {
      if (underPath(pathname, prefix) && (!best || prefix.length > best.length)) best = { href: item.href, length: prefix.length };
    }
  }
  return best?.href ?? null;
}

/**
 * The sub-items an open app shows: its own page first, labelled "Overview" unless the app names it with a
 * sub-item at the same href (Promos → Promo Directory), then the rest.
 */
export function sidebarItems(href: string, subnav: readonly OrgSubNavItem[]): { label: string; href: string }[] {
  const own = subnav.find((item) => item.href === href);
  return [{ label: own?.label ?? "Overview", href }, ...subnav.filter((item) => item.href !== href).map(({ label, href: itemHref }) => ({ label, href: itemHref }))];
}
