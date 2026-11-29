"use server";

import { isAgentEmail } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { readSession } from "@/lib/auth";
import { extensionRedirect, extensionState } from "./connect";
import { createExtensionToken, revokeAllExtensionTokens } from "./tokens";

/** "Connect" on app.<root>/extension/connect: a new key for this person, handed to the extension. */
export async function connectExtension(formData: FormData) {
  const redirectUri = extensionRedirect(String(formData.get("redirect_uri") ?? ""));
  const state = extensionState(String(formData.get("state") ?? ""));
  if (!redirectUri || !state) redirect("/extension?error=The sign-in request was not valid. Start it again from the extension.");
  const auth = await readSession();
  if (!auth.user || isAgentEmail(auth.user.email)) redirect("/extension?error=Sign in to PubCommand first.");
  const token = await createExtensionToken(auth.user.id);
  redirect(`${redirectUri}#${new URLSearchParams({ token, state }).toString()}`);
}

export async function denyExtension(formData: FormData) {
  const redirectUri = extensionRedirect(String(formData.get("redirect_uri") ?? ""));
  const state = extensionState(String(formData.get("state") ?? "")) ?? "";
  if (!redirectUri) redirect("/extension");
  redirect(`${redirectUri}#${new URLSearchParams({ error: "You did not connect the extension.", state }).toString()}`);
}

/** Sign the extension out on every browser (from the install page). */
export async function signOutExtensionEverywhere() {
  const auth = await readSession();
  if (!auth.user) redirect("/extension");
  const count = await revokeAllExtensionTokens(auth.user.id);
  redirect(`/extension?notice=${encodeURIComponent(count ? `Signed the extension out on ${count} browser${count === 1 ? "" : "s"}.` : "The extension was not signed in anywhere.")}`);
}
