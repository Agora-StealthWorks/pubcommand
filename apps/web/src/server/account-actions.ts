"use server";

import { hashPassword } from "@pubcommand/auth";
import { buildSiteUrl, newPasswordProblem, SOCIAL_FIELDS } from "@pubcommand/core";
import { changeOwnPassword, loadOwnProfile, rawPrisma, removeOwnAvatar, setOwnAvatar, setOwnTheme, updateOwnProfile } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, rootDomain, verifyPassword } from "@/lib/auth";
import { currentPasswordLimiter } from "@/lib/password-throttle";
import { currentRequest } from "@/lib/request";

/**
 * Your settings (app.<root>/account): the signed-in person's own profile, picture and password.
 * Works for every signed-in person, organization members and platform staff alike. It always
 * acts on the real signed-in person: viewing an organization as someone else does not reach
 * the app host. Every change is audited (packages/db profile.ts, passwords.ts).
 */

async function back(kind: "error" | "notice", message: string, hash = ""): Promise<never> {
  const request = await currentRequest();
  redirect(
    `${buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/account", search: `?${kind}=${encodeURIComponent(message)}` })}${hash}`,
  );
}

async function accountUser() {
  const auth = await readSession();
  if (!auth.user || !auth.session) {
    const request = await currentRequest();
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login" }));
  }
  // AI agents act through MCP tokens and never change an account.
  if (auth.session.id.startsWith("agent:")) return back("error", "AI agents cannot change an account.");
  return auth;
}

/** The organization a change is also logged in: your primary one, when you are still a member. */
async function primaryOrganization(userId: string): Promise<string | null> {
  return (await loadOwnProfile(userId))?.primaryOrganizationId ?? null;
}

export async function changeMyPassword(formData: FormData) {
  const auth = await accountUser();
  const userId = auth.user.id;
  const user = await rawPrisma().user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) return back("error", "Unknown account.");
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  const hadPassword = Boolean(user.passwordHash);
  if (hadPassword) {
    const limiter = currentPasswordLimiter();
    const wait = limiter.blocked(userId);
    if (wait) return back("error", wait, "#password");
    if (!current || !(await verifyPassword(current, user.passwordHash ?? ""))) {
      limiter.fail(userId);
      return back("error", "Your current password is wrong.", "#password");
    }
    limiter.reset(userId);
  }
  const problem = newPasswordProblem(next, confirm);
  if (problem) return back("error", problem, "#password");
  if (hadPassword && next === current) return back("error", "Pick a new password that is different from the current one.", "#password");
  const result = await changeOwnPassword({
    userId,
    passwordHash: await hashPassword(next),
    keepSessionId: auth.session.id,
    organizationId: await primaryOrganization(userId),
    firstPassword: !hadPassword,
  });
  const others = result.sessionsSignedOut > 0 ? ` You were signed out on ${result.sessionsSignedOut} other device${result.sessionsSignedOut === 1 ? "" : "s"}.` : "";
  return back("notice", `${hadPassword ? "Password changed." : "Password set. Use it with your email to log in next time."}${others}`, "#password");
}

export async function saveMyProfile(formData: FormData) {
  const auth = await accountUser();
  const socials = Object.fromEntries(SOCIAL_FIELDS.map((field) => [field.key, String(formData.get(`social_${field.key}`) ?? "")]));
  let changed: string[] = [];
  try {
    changed = await updateOwnProfile({
      userId: auth.user.id,
      name: String(formData.get("name") ?? ""),
      position: String(formData.get("position") ?? ""),
      primaryOrganizationId: String(formData.get("primaryOrganizationId") ?? ""),
      socials,
    });
  } catch (error) {
    return back("error", error instanceof Error ? error.message : "Could not save your profile.", "#profile");
  }
  return back("notice", changed.length > 0 ? "Profile saved." : "Nothing changed.", "#profile");
}

/** Your settings → Appearance: light or dark, for PubCommand's own screens on every host. */
export async function saveMyTheme(formData: FormData) {
  const auth = await accountUser();
  const theme = formData.get("theme") === "dark" ? "dark" : "light";
  let changed = false;
  try {
    changed = await setOwnTheme({ userId: auth.user.id, theme });
  } catch (error) {
    return back("error", error instanceof Error ? error.message : "Could not save your appearance.", "#appearance");
  }
  return back("notice", changed ? (theme === "dark" ? "Dark mode is on." : "Light mode is on.") : "Nothing changed.", "#appearance");
}

export async function uploadMyAvatar(formData: FormData) {
  const auth = await accountUser();
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) return back("error", "Choose a picture to upload.", "#picture");
  try {
    await setOwnAvatar({ userId: auth.user.id, bytes: new Uint8Array(await file.arrayBuffer()) });
  } catch (error) {
    return back("error", error instanceof Error ? error.message : "Could not save that picture.", "#picture");
  }
  return back("notice", "Picture saved.", "#picture");
}

export async function removeMyAvatar() {
  const auth = await accountUser();
  const removed = await removeOwnAvatar(auth.user.id);
  return back("notice", removed ? "Picture removed. Your initials show instead." : "You have no picture.", "#picture");
}
