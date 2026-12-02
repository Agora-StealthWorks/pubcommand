import { loadUserBadge } from "@pubcommand/db";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { buildUserMenu, type UserMenuModel } from "./user-menu";

/** The top bar's user menu for the signed-in person (never someone staff is viewing as). */
export async function loadUserMenu(user: { id: string; email: string }): Promise<UserMenuModel> {
  const [request, badge] = await Promise.all([currentRequest(), loadUserBadge(user.id)]);
  return buildUserMenu({
    user: { id: user.id, name: badge?.name ?? null, email: badge?.email ?? user.email, avatarVersion: badge?.avatarVersion ?? null, theme: badge?.theme ?? "light" },
    rootDomain: rootDomain(),
    requestHost: request.host,
  });
}
