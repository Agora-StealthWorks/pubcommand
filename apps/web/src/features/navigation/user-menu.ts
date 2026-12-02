import { buildSiteUrl } from "@pubcommand/core";

/**
 * The user menu at the top right of every signed-in shell (organizations and the platform
 * console): the person's picture and name, and links to Your settings, Downloads and Support
 * on the app host, plus Log out. Pure: the caller looks up the person.
 */

export type UserMenuModel = {
  userId: string;
  name: string | null;
  email: string;
  /** /api/avatar/<id>?v=…, or null to show initials. */
  avatarSrc: string | null;
  links: { key: "settings" | "downloads" | "support"; label: string; href: string }[];
  /** The app host's home (choose an organization), where the sidebar's PubCommand logo goes. */
  homeHref: string;
  /** Your settings → Appearance; applied by the sidebar frame on every host. */
  theme: "light" | "dark";
};

/** A full app-host link (buildSiteUrl follows the environment, including ?site=app on plain localhost). */
export function appHostLink(input: { rootDomain: string; requestHost: string }, pathname: string, search?: string): string {
  const url = buildSiteUrl({ rootDomain: input.rootDomain, requestHost: input.requestHost, site: { kind: "app" }, pathname, ...(search ? { search } : {}) });
  // buildSiteUrl leaves out the "/" before a query on the home page (https://app.x.com?home=1).
  return url.replace(/^(https?:\/\/[^/?#]+)\?/, "$1/?");
}

/** ?home=1 keeps the home page from sending a one-organization person straight into it. */
export const APP_HOME_SEARCH = "?home=1";

export function buildUserMenu(input: {
  user: { id: string; name: string | null; email: string; avatarVersion: number | null; theme?: "light" | "dark" };
  rootDomain: string;
  requestHost: string;
}): UserMenuModel {
  const link = (pathname: string) => appHostLink(input, pathname);
  return {
    userId: input.user.id,
    name: input.user.name,
    email: input.user.email,
    avatarSrc: input.user.avatarVersion ? `/api/avatar/${input.user.id}?v=${input.user.avatarVersion}` : null,
    links: [
      { key: "settings", label: "Your settings", href: link("/account") },
      { key: "downloads", label: "Downloads", href: link("/downloads") },
      { key: "support", label: "Support", href: link("/support") },
    ],
    homeHref: appHostLink(input, "/", APP_HOME_SEARCH),
    theme: input.user.theme === "dark" ? "dark" : "light",
  };
}
