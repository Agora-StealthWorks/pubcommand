"use server";

import { buildSiteUrl, hasFullPlatformAccess } from "@pubcommand/core";
import { appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { parsePasted } from "../../../../../modules/support/gaps";
import { AUDIENCE_SLUG } from "../../../../../modules/support/platform-kb";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import type { SecretState } from "../support/actions";
import { mintPlatformSupportKey } from "./api-keys";
import { recordGap } from "./data";
import { BODY_MAX, createArticle, editArticle, retireArticle } from "./editing";
import { connectElevenLabs, disconnectElevenLabs, pushProfileToElevenLabs } from "./platform";
import { syncPlatformSupport } from "./sync";
import { WIDGET_MAX_CHARS, saveWidgetSetting, widgetProblems } from "./widget";

/**
 * Console → Support. Every change here is super admin only (other staff read) and is written to
 * the platform audit log with a real target (platform_support_article, platform_support_audience,
 * platform_support_profile, platform_support_gap, platform_setting). Keys and tokens never go
 * into audit metadata (only a key's prefix).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function superAdmin(back: string) {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !hasFullPlatformAccess(staff.role)) go(back, { error: "Only super admins can change Platform Support." });
  return { actorId: auth.user.id };
}

function go(path: string, flash: { error?: string; notice?: string }): never {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  if (flash.error) params.set("error", flash.error.slice(0, 500));
  if (flash.notice) params.set("notice", flash.notice.slice(0, 500));
  redirect(`${base}?${params.toString()}`);
}

function field(formData: FormData, key: string, max = 2000): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function idOf(formData: FormData, back = "/support", key = "id"): string {
  const value = field(formData, key, 60);
  if (!UUID.test(value)) go(back, { error: "Unknown item." });
  return value.toLowerCase();
}

async function audit(actorId: string, action: string, targetType: string, targetId: string, metadata?: Prisma.InputJsonValue) {
  await appendPlatformAudit({ actorId, action, targetType, targetId, ...(metadata ? { metadata } : {}) });
}

async function liveAudiences(): Promise<Set<string>> {
  return new Set((await platformTx((tx) => tx.platformSupportAudience.findMany({ where: { archivedAt: null }, select: { slug: true } }))).map((row) => row.slug));
}

async function appOrigin(): Promise<string> {
  const request = await currentRequest();
  return buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/" }).replace(/\/$/, "");
}

// ── tutorials ───────────────────────────────────────────────────────────────

export async function resyncSupportAction() {
  const { actorId } = await superAdmin("/support");
  const result = await syncPlatformSupport();
  await audit(actorId, "platform_support.resynced", "platform_support_article", "all", { tutorials: result.tutorials, changelog: result.changelog, orgApps: result.orgApps ?? null, errors: result.errors.length });
  if (result.skipped) go("/support", { error: result.skipped });
  const t = result.tutorials;
  const notice = `Re-synced from the repository: ${t.create} new, ${t.update} updated, ${t.flag} waiting for review, ${t.archive} archived. Changelog: ${result.changelog.created} new, ${result.changelog.updated} updated. Organization apps list: ${result.orgApps ?? "unchanged"}.`;
  go("/support", result.errors.length ? { notice, error: `Some files could not be read: ${result.errors.slice(0, 3).join(" ")}` } : { notice });
}

export async function saveArticleAction(formData: FormData) {
  const id = idOf(formData);
  const back = `/support/articles/${id}`;
  const { actorId } = await superAdmin(back);
  const order = Number(field(formData, "order", 10) || "100");
  const saved = await editArticle({
    id,
    actorId,
    changes: {
      title: field(formData, "title", 200),
      summary: field(formData, "summary", 400),
      body: String(formData.get("body") ?? "").slice(0, BODY_MAX + 1000),
      audience: field(formData, "audience", 60),
      app: field(formData, "app", 60) || null,
      category: field(formData, "category", 40),
      order,
    },
  });
  if (!saved.ok) go(back, { error: saved.error });
  go(back, { notice: "Saved. Your version is kept when the repository syncs; if the repository file changes, you will be asked to review it." });
}

/** Publish a new guide written here (it has no repository file; the sync keeps it). */
export async function createArticleAction(formData: FormData) {
  const back = "/support/articles/new";
  const { actorId } = await superAdmin(back);
  const created = await createArticle({
    slug: field(formData, "slug", 80),
    actorId,
    article: {
      title: field(formData, "title", 200),
      summary: field(formData, "summary", 400),
      body: String(formData.get("body") ?? "").slice(0, BODY_MAX + 1000),
      audience: field(formData, "audience", 60),
      app: field(formData, "app", 60) || null,
      category: field(formData, "category", 40),
      order: Number(field(formData, "order", 10) || "100"),
    },
  });
  if (!created.ok) go(back, { error: created.error });
  go(`/support/articles/${created.id}`, { notice: "Published. People in its audience can read it now." });
}

/** Take a guide down (hidden everywhere; the repository sync leaves it down) or restore it. */
export async function retireArticleAction(formData: FormData) {
  const id = idOf(formData);
  const back = `/support/articles/${id}`;
  const { actorId } = await superAdmin(back);
  const retire = field(formData, "restore", 2) !== "1";
  const done = await retireArticle({ id, retire, actorId });
  if (!done.ok) go(back, { error: done.error });
  go(back, { notice: retire ? "Taken down. Nobody sees it, the support agent no longer gets it, and the repository sync leaves it down." : "Restored." });
}

/** "Repo updated, review": take the repository's newer version (your edit is replaced). */
export async function takeRepoVersionAction(formData: FormData) {
  const id = idOf(formData);
  const back = `/support/articles/${id}`;
  const { actorId } = await superAdmin(back);
  await platformTx(async (tx) => {
    const row = await tx.platformSupportArticle.findUnique({ where: { id } });
    if (!row?.pendingHash) return;
    await tx.platformSupportArticle.update({
      where: { id },
      data: {
        title: row.pendingTitle ?? row.title,
        summary: row.pendingSummary ?? row.summary,
        body: row.pendingBody ?? row.body,
        sourceHash: row.pendingHash,
        editedAt: null,
        editedById: null,
        repoChangedAt: null,
        pendingTitle: null,
        pendingSummary: null,
        pendingBody: null,
        pendingHash: null,
      },
    });
  });
  // The file's audience, app and order come back on the next sync (the hash no longer matches).
  await platformTx((tx) => tx.platformSupportArticle.update({ where: { id }, data: { sourceHash: "" } }));
  await syncPlatformSupport();
  await audit(actorId, "platform_support.article.repo_taken", "platform_support_article", id);
  go(back, { notice: "The repository version is live. Later repository changes update it automatically again." });
}

/** "Repo updated, review": keep the console edit and stop flagging this repository version. */
export async function keepEditAction(formData: FormData) {
  const id = idOf(formData);
  const back = `/support/articles/${id}`;
  const { actorId } = await superAdmin(back);
  await platformTx(async (tx) => {
    const row = await tx.platformSupportArticle.findUnique({ where: { id }, select: { pendingHash: true } });
    if (!row?.pendingHash) return;
    await tx.platformSupportArticle.update({ where: { id }, data: { sourceHash: row.pendingHash, repoChangedAt: null, pendingTitle: null, pendingSummary: null, pendingBody: null, pendingHash: null } });
  });
  await audit(actorId, "platform_support.article.edit_kept", "platform_support_article", id);
  go(back, { notice: "Your version stays. You will be asked again if the repository file changes later." });
}

/** Drop the console edit and follow the repository file again. */
export async function revertToRepoAction(formData: FormData) {
  const id = idOf(formData);
  const back = `/support/articles/${id}`;
  const { actorId } = await superAdmin(back);
  await platformTx((tx) =>
    tx.platformSupportArticle.update({ where: { id }, data: { editedAt: null, editedById: null, sourceHash: "", repoChangedAt: null, pendingTitle: null, pendingSummary: null, pendingBody: null, pendingHash: null } }),
  );
  await syncPlatformSupport();
  await audit(actorId, "platform_support.article.reverted", "platform_support_article", id);
  go(back, { notice: "Back to the repository version." });
}

// ── audiences ───────────────────────────────────────────────────────────────

export async function saveAudienceAction(formData: FormData) {
  const back = "/support?tab=audiences";
  const { actorId } = await superAdmin(back);
  const name = field(formData, "name", 80);
  const description = field(formData, "description", 300);
  const order = Number(field(formData, "order", 10) || "100");
  if (!name) go(back, { error: "An audience needs a name." });
  if (!Number.isInteger(order)) go(back, { error: "Order must be a whole number." });
  const id = field(formData, "id", 60);
  if (id) {
    if (!UUID.test(id)) go(back, { error: "Unknown audience." });
    await platformTx((tx) => tx.platformSupportAudience.update({ where: { id }, data: { name, description, order } }));
    await audit(actorId, "platform_support.audience.updated", "platform_support_audience", id, { name });
    go(back, { notice: `${name} saved.` });
  }
  const slug = field(formData, "slug", 60).toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!AUDIENCE_SLUG.test(slug)) go(back, { error: "The short name must be lowercase words joined by hyphens." });
  const exists = await platformTx((tx) => tx.platformSupportAudience.findUnique({ where: { slug }, select: { id: true } }));
  if (exists) go(back, { error: `An audience called ${slug} already exists.` });
  const row = await platformTx((tx) => tx.platformSupportAudience.create({ data: { slug, name, description, order } }));
  await audit(actorId, "platform_support.audience.created", "platform_support_audience", row.id, { slug, name });
  go(back, { notice: `${name} added. Only PubCommand staff qualify for a new audience until an access profile is allowed to read it.` });
}

export async function archiveAudienceAction(formData: FormData) {
  const back = "/support?tab=audiences";
  const id = idOf(formData, back);
  const { actorId } = await superAdmin(back);
  const restore = formData.get("restore") === "1";
  const row = await platformTx((tx) => tx.platformSupportAudience.findUnique({ where: { id } }));
  if (!row) go(back, { error: "Unknown audience." });
  if (!restore) {
    const inUse = await platformTx((tx) => tx.platformSupportArticle.count({ where: { audience: row.slug, archivedAt: null } }));
    if (inUse) go(back, { error: `${row.name} still has ${inUse} tutorial${inUse === 1 ? "" : "s"}. Move them to another audience first.` });
  }
  await platformTx((tx) => tx.platformSupportAudience.update({ where: { id }, data: { archivedAt: restore ? null : new Date() } }));
  await audit(actorId, restore ? "platform_support.audience.restored" : "platform_support.audience.archived", "platform_support_audience", id, { slug: row.slug });
  go(back, { notice: restore ? `${row.name} is back.` : `${row.name} archived.` });
}

// ── gaps ────────────────────────────────────────────────────────────────────

export async function addGapsAction(formData: FormData) {
  const { actorId } = await superAdmin("/support?tab=gaps");
  const gaps = parsePasted(field(formData, "questions", 20_000));
  let added = 0;
  for (const gap of gaps.slice(0, 50)) if ((await recordGap({ question: gap.question, reason: gap.reason, source: "manual", actorId })) === "added") added += 1;
  await audit(actorId, "platform_support.gaps.added", "platform_support_gap", "manual", { pasted: gaps.length, added });
  go("/support?tab=gaps", { notice: `${added} new question${added === 1 ? "" : "s"} added (${gaps.length - added} already there).` });
}

export async function setGapStatusAction(formData: FormData) {
  const id = idOf(formData, "/support?tab=gaps");
  const { actorId } = await superAdmin("/support?tab=gaps");
  const status = field(formData, "status", 20);
  if (status !== "resolved" && status !== "dismissed" && status !== "open") go("/support?tab=gaps", { error: "Unknown status." });
  const articleSlug = field(formData, "article", 120);
  const article = articleSlug ? await platformTx((tx) => tx.platformSupportArticle.findUnique({ where: { slug: articleSlug }, select: { id: true } })) : null;
  await platformTx((tx) => tx.platformSupportGap.update({ where: { id }, data: { status, resolvedAt: status === "open" ? null : new Date(), articleId: article?.id ?? null } }));
  await audit(actorId, `platform_support.gap.${status}`, "platform_support_gap", id, article ? { articleId: article.id } : undefined);
  go("/support?tab=gaps", { notice: status === "resolved" ? "Marked answered." : status === "dismissed" ? "Dismissed." : "Reopened." });
}

// ── access profiles (agents and API keys) ───────────────────────────────────

export async function saveProfileAction(formData: FormData) {
  const back = "/support?tab=connect";
  const { actorId } = await superAdmin(back);
  const name = field(formData, "name", 80);
  const live = await liveAudiences();
  const audiences = [...new Set(formData.getAll("audiences").map(String))].filter((slug) => live.has(slug));
  const remoteAgentId = field(formData, "remoteAgentId", 120) || null;
  const personaName = field(formData, "personaName", 60);
  const agentContext = String(formData.get("agentContext") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 8000);
  if (!name) go(back, { error: "A profile needs a name." });
  if (!audiences.length) go(back, { error: "Tick at least one audience this profile may read." });
  const id = field(formData, "id", 60);
  if (id) {
    if (!UUID.test(id)) go(back, { error: "Unknown profile." });
    await platformTx((tx) => tx.platformSupportProfile.update({ where: { id }, data: { name, audiences, remoteAgentId, personaName, agentContext } }));
    await audit(actorId, "platform_support.profile.updated", "platform_support_profile", id, { audiences: audiences.join(","), agent: Boolean(remoteAgentId), context: agentContext.length > 0 });
    go(back, { notice: `${name} saved. Push to ElevenLabs to send the change.` });
  }
  const row = await platformTx((tx) => tx.platformSupportProfile.create({ data: { name, audiences, remoteAgentId, personaName, agentContext, createdById: actorId } }));
  await audit(actorId, "platform_support.profile.created", "platform_support_profile", row.id, { audiences: audiences.join(","), agent: Boolean(remoteAgentId) });
  go(back, { notice: `${name} added. Make a key for an AI chat tool, or push it to ElevenLabs.` });
}

export async function profileKeyAction(_previous: SecretState, formData: FormData): Promise<SecretState> {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!auth.user || !staff || !staffReady(staff, auth.session) || !hasFullPlatformAccess(staff.role)) return { ok: false, error: "Only super admins can make keys." };
  const id = field(formData, "profileId", 60);
  if (!UUID.test(id)) return { ok: false, error: "Unknown profile." };
  const minted = mintPlatformSupportKey();
  // A new key replaces the old one, including the copy held in ElevenLabs (pushed again on the next push).
  const updated = await platformTx((tx) => tx.platformSupportProfile.updateMany({ where: { id, archivedAt: null }, data: { keyHash: minted.hash, keyPrefix: minted.prefix, keyCreatedAt: new Date(), remoteSecretId: null } }));
  if (!updated.count) return { ok: false, error: "That profile no longer exists." };
  await audit(auth.user.id, "platform_support.profile.key_created", "platform_support_profile", id, { prefix: minted.prefix });
  return { ok: true, secret: minted.key, label: "Platform Support key" };
}

export async function archiveProfileAction(formData: FormData) {
  const back = "/support?tab=connect";
  const id = idOf(formData, back);
  const { actorId } = await superAdmin(back);
  await platformTx((tx) => tx.platformSupportProfile.update({ where: { id }, data: { archivedAt: new Date(), keyHash: null, remoteSecretId: null } }));
  await audit(actorId, "platform_support.profile.archived", "platform_support_profile", id);
  go(back, { notice: "Profile archived. Its key stops working at once." });
}

export async function pushProfileAction(formData: FormData) {
  const back = "/support?tab=connect";
  const id = idOf(formData, back, "profileId");
  const { actorId } = await superAdmin(back);
  const origin = await appOrigin();
  try {
    const result = await pushProfileToElevenLabs({ profileId: id, force: formData.get("force") === "on", origin });
    await audit(actorId, "platform_support.profile.pushed", "platform_support_profile", id, { create: result.create, update: result.update, remove: result.remove, tools: result.tools, errors: result.errors.length });
    const notice = `Pushed to ElevenLabs: ${result.create} new, ${result.update} updated, ${result.remove} removed, ${result.unchanged} unchanged, ${result.tools} tools.${result.agentConfigured ? " The agent was updated." : ""} ${result.warnings.join(" ")}`;
    go(back, result.errors.length ? { notice, error: result.errors.slice(0, 3).join(" ") } : { notice });
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    go(back, { error: error instanceof Error ? error.message : "The push failed." });
  }
}

// ── ElevenLabs connection ───────────────────────────────────────────────────

export async function connectElevenLabsAction(formData: FormData) {
  const back = "/support?tab=connect";
  const { actorId } = await superAdmin(back);
  if (formData.get("intent") === "disconnect") {
    await disconnectElevenLabs();
    await audit(actorId, "platform_support.elevenlabs.disconnected", "platform_setting", "support_elevenlabs");
    go(back, { notice: "ElevenLabs disconnected. The stored key is deleted." });
  }
  const apiKey = field(formData, "apiKey", 300);
  if (!apiKey) go(back, { error: "Paste the ElevenLabs API key." });
  await connectElevenLabs({ apiKey, actorId });
  await audit(actorId, "platform_support.elevenlabs.connected", "platform_setting", "support_elevenlabs");
  go(back, { notice: "ElevenLabs connected. The key is stored encrypted." });
}

// ── chat widget ─────────────────────────────────────────────────────────────

export async function saveWidgetAction(formData: FormData) {
  const { actorId } = await superAdmin("/support?tab=widget");
  const html = String(formData.get("html") ?? "").trim().slice(0, WIDGET_MAX_CHARS + 1);
  const enabled = formData.get("enabled") === "on";
  const problems = widgetProblems(html);
  if (problems.length) go("/support?tab=widget", { error: problems.join(" ") });
  await saveWidgetSetting({ enabled: enabled && Boolean(html), html }, actorId);
  await audit(actorId, "platform_support.widget.saved", "platform_setting", "support_chat_widget", { enabled: enabled && Boolean(html), chars: html.length });
  go("/support?tab=widget", { notice: enabled && html ? "Saved. The widget shows bottom-right on signed-in pages." : "Saved. The widget is off." });
}
