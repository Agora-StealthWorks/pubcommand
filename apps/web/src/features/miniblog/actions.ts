"use server";

import { cleanCustomAd } from "./ad-html";
import { assertAgentMay } from "@/lib/auth";
import { Prisma, appendOrgAudit, loadBrandLook, syncBrandLook, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { miniBlogPath } from "../../../../../modules/miniblog/paths";
import { RESERVED_POST_SLUGS, checkSite, isValidSlug, normalizeSlug } from "../../../../../modules/miniblog/site";
import { teachPost } from "./brain";
import { removePostFromCalendar, syncPostToCalendar } from "./calendar";
import { UUID_RE, loadMediums, orgTimezone } from "./data";
import { MAX_AD_CODE_LENGTH, acceptAdChoice, newAdCodeId, parseAdChoice, parseAdCodes, resolveAd, resolvedAdLinks, type AdCode, type AdNetwork, AD_NETWORKS } from "../../../../../modules/miniblog/ads";
import {
  AD_SLOTS,
  MAX_LIBRARY_ADS,
  customAdImages,
  hasContent,
  newLibraryId,
  parseAdLibrary,
  parseBottomPosition,
  parseCustomAd,
  type AdSlot,
  type CustomAd,
  type LibraryAd,
} from "../../../../../modules/miniblog/custom-ads";
import { acceptMedium, mediumsFromText } from "../../../../../modules/miniblog/mediums";
import { acceptCategory, categoriesFromText } from "../../../../../modules/miniblog/post-fields";
import { DEFAULT_THEME, isThemeId, themeById } from "../../../../../modules/miniblog/themes";
import { bool, color, int, optional, optionalColor, storeLogo, text, url, zoned } from "./form-input";
import { syncPostLinks } from "./links";
import { miniblogAction, miniblogWriteCtx, withMessage, type MiniBlogCtx } from "./guard";
import { publicLinker } from "../domains/public-links";
import { richFromInput } from "./sanitize";

function audit(ctx: MiniBlogCtx, action: string, targetType: string, targetId: string, metadata?: Prisma.InputJsonValue) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType, targetId, metadata });
}

async function ownSite(ctx: MiniBlogCtx, siteId: string) {
  const site = UUID_RE.test(siteId) ? await tenantDb(ctx.resolved.id).textSite.findFirst({ where: { id: siteId, brandId: ctx.brand.id, deletedAt: null } }) : null;
  if (!site) redirect(withMessage("/mini-blog", "error", "That Mini-Blog no longer exists."));
  return site;
}

/** The form-field prefix of each ad slot (topAd, contentAd, bottomAd). */
const SLOT_FIELD: Record<AdSlot, string> = { top: "topAd", content: "contentAd", bottom: "bottomAd" };

/** The custom ad JSON under a form key, parsed but not yet checked (null when it is not one). */
function parseCustomField(formData: FormData, key: string): CustomAd | null {
  try {
    return cleanCustomAd(parseCustomAd(JSON.parse(String(formData.get(key) ?? "null").slice(0, 20_000))));
  } catch {
    return null;
  }
}

/** Which of the image ids submitted under these form keys were uploaded to this Mini-Blog (ad images must be). */
async function siteImageIds(organizationId: string, siteId: string, formData: FormData, keys: readonly string[]): Promise<Set<string>> {
  const wanted = [...new Set(keys.flatMap((key) => customAdImages(parseCustomField(formData, key))))];
  if (!wanted.length) return new Set();
  const rows = await tenantDb(organizationId).funnelAsset.findMany({ where: { id: { in: wanted }, ownerId: siteId, kind: { in: ["post_image", "logo"] } }, select: { id: true } });
  return new Set(rows.map((row) => row.id.toLowerCase()));
}

/** A custom ad with any image that is not this Mini-Blog's removed. */
function keepOwnImages(ad: CustomAd, images: Set<string>): CustomAd {
  if (ad.type === "space") return { ...ad, imageId: ad.imageId && images.has(ad.imageId) ? ad.imageId : null };
  if (ad.type === "stack") return { ...ad, items: ad.items.map((item) => ({ ...item, imageId: item.imageId && images.has(item.imageId) ? item.imageId : null })) };
  if (ad.type === "ribbon") return { ...ad, imageId: ad.imageId && images.has(ad.imageId) ? ad.imageId : null, sourceIconId: ad.sourceIconId && images.has(ad.sourceIconId) ? ad.sourceIconId : null };
  return ad;
}

/** A custom ad submitted as JSON (`<field>Custom`, or the library form's `ad`), cleaned; null when it is not one. */
function readCustomJson(formData: FormData, key: string, images: Set<string>): CustomAd | null {
  const ad = parseCustomField(formData, key);
  return ad ? keepOwnImages(ad, images) : null;
}

/**
 * One ad slot from the post form: its choice (kept only if valid), the text ad's
 * text and link, and the space ad / stack content. `ad` is the custom ad typed on
 * the post (for "Save to ad library").
 */
function readSlot(formData: FormData, slot: AdSlot, codes: readonly AdCode[], library: readonly LibraryAd[], images: Set<string>) {
  const field = SLOT_FIELD[slot];
  const choice = acceptAdChoice(text(formData, field, 60), codes, library);
  const kind = parseAdChoice(choice);
  const textValue = optional(formData, `${field}Text`, 400);
  const link = url(formData, `${field}Link`);
  // Kept whatever the slot shows now, like the text ad's columns, so switching back does not lose the work.
  const stored = readCustomJson(formData, `${field}Custom`, images);
  const typedCustom = stored && kind.kind === "custom" && stored.type === kind.type ? stored : null;
  if (kind.kind === "custom" && kind.type === "text") {
    // The text and link are the post's columns; only the sponsor line and look go in the JSON (no second copy of the text).
    const extras = typedCustom?.type === "text" ? { sponsor: typedCustom.sponsor ?? "", look: typedCustom.look ?? "box" } : { sponsor: "", look: "box" as const };
    const ad: CustomAd = { type: "text", text: textValue ?? "", link, ...extras };
    const custom = extras.sponsor || extras.look !== "box" ? ({ type: "text", ...extras } as Prisma.InputJsonValue) : null;
    return { choice, text: textValue, link, custom, ad };
  }
  const custom = typedCustom && typedCustom.type !== "text" ? typedCustom : null;
  const ad: CustomAd | null = kind.kind === "custom" ? custom : null;
  return { choice, text: textValue, link, custom: custom as Prisma.InputJsonValue | null, ad };
}

async function uniqueSiteSlug(organizationId: string, wanted: string, exceptId?: string): Promise<string> {
  const base = normalizeSlug(wanted) || "blog";
  const db = tenantDb(organizationId);
  let slug = base;
  for (let n = 2; await db.textSite.count({ where: { slug, ...(exceptId ? { id: { not: exceptId } } : {}) } }); n += 1) slug = `${base.slice(0, 55)}-${n}`;
  return slug;
}

async function uniquePostSlug(organizationId: string, siteId: string, wanted: string, exceptId?: string): Promise<string> {
  let base = normalizeSlug(wanted) || "post";
  if ((RESERVED_POST_SLUGS as readonly string[]).includes(base)) base = `${base}-post`;
  const db = tenantDb(organizationId);
  let slug = base;
  for (let n = 2; await db.textPost.count({ where: { siteId, slug, ...(exceptId ? { id: { not: exceptId } } : {}) } }); n += 1) slug = `${base.slice(0, 55)}-${n}`;
  return slug;
}

export async function createSite(formData: FormData) {
  const ctx = await miniblogAction("/mini-blog", "miniblog.write");
  const name = text(formData, "name", 120) || "Mini-Blog";
  const db = tenantDb(ctx.resolved.id);
  const medium = acceptMedium(text(formData, "medium", 40), await loadMediums(ctx.resolved.id), null);
  const wantedCode = optional(formData, "calendarCode", 40);
  const calendarCode = wantedCode && (await db.calendarPublication.count({ where: { brandId: ctx.brand.id, code: wantedCode } })) ? wantedCode : null;
  const theme = themeById(DEFAULT_THEME);
  // Starts in the brand look (Settings → Brands): header and accent colors, logo and logo size,
  // kept in step with the branding until "Use the brand look" is turned off in its settings.
  const site = await db.textSite.create({
    data: {
      organizationId: ctx.resolved.id,
      brandId: ctx.brand.id,
      name,
      slug: await uniqueSiteSlug(ctx.resolved.id, name),
      programName: name,
      companyName: ctx.brand.name,
      medium,
      calendarCode,
      // New Mini-Blogs start in the T-Letter look (and the brand's colors, below).
      theme: theme.id,
      headerBg: theme.headerBg,
      accentColor: theme.accent,
      // Starts at the brand's logo size; after that the Mini-Blog's slider decides.
      logoHeight: (await loadBrandLook(ctx.resolved.id, ctx.brand.id)).logoHeight,
      archivesEnabled: true,
      followBrand: true,
      createdById: ctx.actorId,
    },
  });
  await syncBrandLook(ctx.resolved.id, ctx.brand.id, { siteIds: [site.id] });
  await audit(ctx, "miniblog.site.created", "text_site", site.id, { medium });
  redirect(`/mini-blog/${site.id}?tab=settings`);
}

export async function saveSite(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const back = `/mini-blog/${siteId}?tab=settings`;
  const ctx = await miniblogAction(back, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const wanted = normalizeSlug(text(formData, "slug", 80));
  if (!isValidSlug(wanted)) redirect(withMessage(back, "error", "The link name must be lowercase letters, numbers and dashes."));
  const logo = await storeLogo(ctx.resolved.id, site.id, formData.get("logo"));
  if (logo && "error" in logo) redirect(withMessage(back, "error", logo.error));
  const wantedTheme = text(formData, "theme", 30);
  const theme = isThemeId(wantedTheme) ? wantedTheme : site.theme;
  const medium = acceptMedium(text(formData, "medium", 40), await loadMediums(ctx.resolved.id), site.medium);
  await tenantDb(ctx.resolved.id).textSite.updateMany({
    where: { id: site.id },
    data: {
      name: text(formData, "name", 120) || site.name,
      slug: await uniqueSiteSlug(ctx.resolved.id, wanted, site.id),
      tagline: text(formData, "tagline", 200),
      introHtml: richFromInput(text(formData, "introHtml", 20_000)),
      programName: text(formData, "programName", 120),
      companyName: text(formData, "companyName", 120),
      messageFrequency: text(formData, "messageFrequency", 120) || "Message frequency varies",
      helpContact: text(formData, "helpContact", 120),
      privacyUrl: url(formData, "privacyUrl"),
      termsUrl: url(formData, "termsUrl"),
      logoUrl: url(formData, "logoUrl"),
      logoHeight: int(formData, "logoHeight", site.logoHeight, 16, 120),
      headerBg: color(formData, "headerBg", site.headerBg),
      accentColor: color(formData, "accentColor", site.accentColor),
      // Empty = the theme's page color / the link color.
      pageBg: optionalColor(formData, "pageBg"),
      buttonColor: optionalColor(formData, "buttonColor"),
      borderColor: optionalColor(formData, "borderColor"),
      theme,
      medium,
      postCategories: categoriesFromText(text(formData, "postCategories", 4000)),
      archivesEnabled: bool(formData, "archivesEnabled"),
      calendarCode: optional(formData, "calendarCode", 40),
      brainSyncEnabled: bool(formData, "brainSyncEnabled"),
      followBrand: bool(formData, "followBrand"),
      ...(logo && "id" in logo ? { logoAssetId: logo.id } : bool(formData, "removeLogo") ? { logoAssetId: null } : {}),
    },
  });
  // "Use the brand look": colors, logo and logo size come from Settings → Brands.
  if (bool(formData, "followBrand")) await syncBrandLook(ctx.resolved.id, ctx.brand.id, { siteIds: [site.id] });
  await audit(ctx, "miniblog.site.updated", "text_site", site.id);
  redirect(withMessage(back, "notice", "Saved."));
}

export async function setSiteStatus(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const back = `/mini-blog/${siteId}?tab=settings`;
  const ctx = await miniblogAction(back, "miniblog.manage");
  const site = await ownSite(ctx, siteId);
  const live = text(formData, "intent", 20) === "live";
  if (live) {
    const result = checkSite(site);
    if (result.errors.length) redirect(withMessage(back, "error", `Fix ${result.errors.length === 1 ? "this" : "these"} first: ${result.errors.join(" ")}`));
  }
  await tenantDb(ctx.resolved.id).textSite.updateMany({ where: { id: site.id }, data: { status: live ? "live" : "draft" } });
  await audit(ctx, live ? "miniblog.site.published" : "miniblog.site.unpublished", "text_site", site.id);
  redirect(withMessage(back, "notice", live ? "The Mini-Blog is live." : "The Mini-Blog is offline. Its links now show “not found”."));
}

export async function deleteSite(formData: FormData) {
  await assertAgentMay("delete", "miniblog");
  const siteId = text(formData, "siteId", 40);
  const ctx = await miniblogAction(`/mini-blog/${siteId}?tab=settings`, "miniblog.manage");
  const site = await ownSite(ctx, siteId);
  if (text(formData, "confirm", 200) !== site.name) redirect(withMessage(`/mini-blog/${site.id}?tab=settings`, "error", "Type the Mini-Blog name exactly to delete it."));
  await tenantDb(ctx.resolved.id).textSite.updateMany({ where: { id: site.id }, data: { deletedAt: new Date(), status: "draft", slug: `${site.slug.slice(0, 40)}-deleted-${Date.now().toString(36)}` } });
  await audit(ctx, "miniblog.site.deleted", "text_site", site.id);
  redirect(withMessage("/mini-blog", "notice", "Mini-Blog deleted. Its opt-in records are kept."));
}

export async function createPost(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const ctx = await miniblogAction(`/mini-blog/${siteId}`, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const title = text(formData, "title", 200) || "Untitled post";
  const post = await tenantDb(ctx.resolved.id).textPost.create({
    data: { organizationId: ctx.resolved.id, siteId: site.id, title, slug: await uniquePostSlug(ctx.resolved.id, site.id, title), createdById: ctx.actorId },
  });
  await audit(ctx, "miniblog.post.created", "text_post", post.id);
  // On the Calendar from the start (as Drafting, on its publish date).
  let notice = "";
  if (ctx.subject.entitledModuleIds.includes("editorial")) {
    const publicUrl = (await publicLinker({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host })).url(miniBlogPath(site.slug, post.slug));
    const synced = await syncPostToCalendar({ organizationId: ctx.resolved.id, postId: post.id, actorId: ctx.actorId, publicUrl }).catch((error) => {
      console.error("[miniblog] calendar sync failed", post.id, error);
      return "skipped" as const;
    });
    if (synced === "created") notice = "Post created and added to the Calendar.";
  }
  redirect(notice ? withMessage(`/mini-blog/${site.id}/posts/${post.id}`, "notice", notice) : `/mini-blog/${site.id}/posts/${post.id}`);
}

export async function savePost(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const postId = text(formData, "postId", 40);
  const back = `/mini-blog/${siteId}/posts/${postId}`;
  const intent = text(formData, "intent", 20);
  const publishing = intent === "publish";
  const ctx = await miniblogAction(back, publishing || intent === "unpublish" ? "miniblog.publish" : "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const db = tenantDb(ctx.resolved.id);
  const post = UUID_RE.test(postId) ? await db.textPost.findFirst({ where: { id: postId, siteId: site.id, deletedAt: null } }) : null;
  if (!post) redirect(withMessage(`/mini-blog/${site.id}`, "error", "That post no longer exists."));
  const timeZone = await orgTimezone(ctx.resolved.id);
  const title = text(formData, "title", 200) || post.title;
  const slug = await uniquePostSlug(ctx.resolved.id, site.id, text(formData, "slug", 80) || title, post.id);
  const publishAt = zoned(formData, "publishAt", timeZone) ?? post.publishAt;
  const status = publishing ? "published" : intent === "unpublish" ? "draft" : post.status;
  const buttonText = optional(formData, "buttonText", 60);
  const buttonUrl = url(formData, "buttonUrl");
  const bodyHtml = richFromInput(text(formData, "bodyHtml", 100_000));
  const codes = parseAdCodes(site.adCodes);
  // The three ad slots. "Save to ad library" turns a custom ad into a library ad the slot then points at.
  let library = parseAdLibrary(site.adLibrary);
  const images = await siteImageIds(ctx.resolved.id, site.id, formData, AD_SLOTS.map((slot) => `${SLOT_FIELD[slot]}Custom`));
  const saved: string[] = [];
  const slots = {} as Record<AdSlot, ReturnType<typeof readSlot>>;
  for (const slot of AD_SLOTS) {
    const read = readSlot(formData, slot, codes, library, images);
    const libName = text(formData, `${SLOT_FIELD[slot]}LibName`, 80);
    if (bool(formData, `${SLOT_FIELD[slot]}SaveLib`) && read.ad && hasContent(read.ad) && libName && library.length < MAX_LIBRARY_ADS) {
      const id = newLibraryId(libName, library);
      library = [...library, { id, name: libName, ad: read.ad }];
      saved.push(libName);
      // The library ad is now the one record: no second copy stays on the post.
      slots[slot] = { ...read, choice: `lib:${id}`, text: null, link: null, custom: null };
    } else slots[slot] = read;
  }
  if (saved.length) {
    await db.textSite.updateMany({ where: { id: site.id }, data: { adLibrary: library } });
    await audit(ctx, "miniblog.ad_library.updated", "text_site", site.id, { added: saved });
  }
  const { top, content, bottom } = slots;
  await db.textPost.updateMany({
    where: { id: post.id },
    data: {
      title,
      slug,
      publishAt,
      status,
      bodyHtml,
      actionToTake: optional(formData, "actionToTake", 1000),
      actionSecondary: optional(formData, "actionSecondary", 300),
      buttonText: buttonText && buttonUrl ? buttonText : null,
      buttonUrl: buttonText && buttonUrl ? buttonUrl : null,
      category: acceptCategory(text(formData, "category", 60), site.postCategories),
      tickers: optional(formData, "tickers", 120)?.toUpperCase() ?? null,
      topAd: top.choice,
      topAdText: top.text,
      topAdLink: top.link,
      topAdCustom: top.custom ?? Prisma.DbNull,
      contentAd: content.choice,
      contentAdText: content.text,
      contentAdLink: content.link,
      contentAdCustom: content.custom ?? Prisma.DbNull,
      bottomAd: bottom.choice,
      bottomAdText: bottom.text,
      bottomAdLink: bottom.link,
      bottomAdCustom: bottom.custom ?? Prisma.DbNull,
      bottomAdPosition: parseBottomPosition(text(formData, "bottomAdPosition", 10)),
    },
  });
  // Every link becomes a tracked link (click counts per post): body links, the button (CTA) and every ad link (Ad).
  const adLinks = AD_SLOTS.flatMap((slot) => resolvedAdLinks(resolveAd(slots[slot].choice, { text: slots[slot].text, link: slots[slot].link, custom: slots[slot].custom }, codes, library)));
  await syncPostLinks(ctx.resolved.id, { id: post.id, siteId: site.id, bodyHtml, buttonUrl: buttonText && buttonUrl ? buttonUrl : null, buttonText, adLinks }).catch((error: unknown) => console.error("[miniblog] link sync failed", post.id, error));
  await audit(ctx, publishing ? "miniblog.post.published" : intent === "unpublish" ? "miniblog.post.unpublished" : "miniblog.post.updated", "text_post", post.id);
  let notice = intent === "unpublish" ? "Moved back to draft." : "Saved.";
  if (status === "published") notice = publishAt > new Date() ? (publishing ? "Scheduled. It goes live at the publish time." : "Saved. Still scheduled.") : publishing ? "Published." : "Saved.";
  if (saved.length) notice += ` Added to the ad library: ${saved.join(", ")}.`;
  // Drafts are on the Calendar too (Drafting), on the publish date; saving keeps the issue in step.
  if (ctx.subject.entitledModuleIds.includes("editorial")) {
    const publicUrl = (await publicLinker({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host })).url(miniBlogPath(site.slug, slug));
    const synced = await syncPostToCalendar({ organizationId: ctx.resolved.id, postId: post.id, actorId: ctx.actorId, publicUrl }).catch((error) => {
      console.error("[miniblog] calendar sync failed", post.id, error);
      return "skipped" as const;
    });
    if (synced === "created") notice += " Added to the Calendar.";
    if (synced === "updated") notice += " Calendar issue updated.";
  }
  if (status === "published") after(() => teachPost({ organizationId: ctx.resolved.id, postId: post.id, actorId: ctx.actorId }));
  redirect(withMessage(back, "notice", notice));
}

export async function deletePost(formData: FormData) {
  await assertAgentMay("delete", "miniblog");
  const siteId = text(formData, "siteId", 40);
  const postId = text(formData, "postId", 40);
  const ctx = await miniblogAction(`/mini-blog/${siteId}`, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  if (!UUID_RE.test(postId)) redirect(`/mini-blog/${site.id}`);
  const deleted = await tenantDb(ctx.resolved.id).textPost.updateMany({ where: { id: postId, siteId: site.id, deletedAt: null }, data: { deletedAt: new Date(), slug: `deleted-${postId.slice(0, 8)}-${Date.now().toString(36)}` } });
  const offCalendar = deleted.count ? await removePostFromCalendar(ctx.resolved.id, postId, ctx.actorId).catch(() => false) : false;
  await audit(ctx, "miniblog.post.deleted", "text_post", postId);
  redirect(withMessage(`/mini-blog/${site.id}`, "notice", `Post moved to the Recycle bin.${offCalendar ? " Its Calendar issue was removed." : ""}`));
}

/**
 * Reset one post's stats: views and clicks from before now stop counting (Stats panel, posts
 * table, Ads tab, Calendar, Brain). Nothing is deleted, so "Undo reset" brings them back.
 */
export async function resetPostStats(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const postId = text(formData, "postId", 40);
  const undo = text(formData, "undo", 5) === "1";
  const back = `/mini-blog/${siteId}/posts/${postId}`;
  const ctx = await miniblogAction(back, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  if (!UUID_RE.test(postId)) redirect(`/mini-blog/${site.id}`);
  const updated = await tenantDb(ctx.resolved.id).textPost.updateMany({ where: { id: postId, siteId: site.id, deletedAt: null }, data: { statsResetAt: undo ? null : new Date() } });
  if (!updated.count) redirect(withMessage(`/mini-blog/${site.id}`, "error", "That post was not found."));
  await audit(ctx, undo ? "miniblog.post.stats_reset_undone" : "miniblog.post.stats_reset", "text_post", postId);
  // The Brain note carries the post's view count: refresh it (skips drafts and Brain sync off).
  after(() => teachPost({ organizationId: ctx.resolved.id, postId, actorId: ctx.actorId }));
  redirect(withMessage(back, "notice", undo ? "Stats reset undone. All views and clicks count again." : "Stats reset. Views and clicks count from now."));
}

/** Recycle bin → restore a deleted post with its status and stats (a fresh link name if its old one was taken), and put it back on the Calendar. */
export async function restorePost(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const postId = text(formData, "postId", 40);
  const back = `/mini-blog/${siteId}?tab=trash`;
  const ctx = await miniblogAction(back, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const db = tenantDb(ctx.resolved.id);
  const post = UUID_RE.test(postId) ? await db.textPost.findFirst({ where: { id: postId, siteId: site.id, deletedAt: { not: null } } }) : null;
  if (!post) redirect(withMessage(back, "error", "That post is not in the Recycle bin."));
  const slug = await uniquePostSlug(ctx.resolved.id, site.id, post.title, post.id);
  await db.textPost.updateMany({ where: { id: post.id }, data: { deletedAt: null, slug } });
  await audit(ctx, "miniblog.post.restored", "text_post", post.id);
  if (ctx.subject.entitledModuleIds.includes("editorial")) {
    const publicUrl = (await publicLinker({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host })).url(miniBlogPath(site.slug, slug));
    await syncPostToCalendar({ organizationId: ctx.resolved.id, postId: post.id, actorId: ctx.actorId, publicUrl }).catch((error) => console.error("[miniblog] calendar sync failed", post.id, error));
  }
  redirect(withMessage(`/mini-blog/${site.id}/posts/${post.id}`, "notice", "Post restored."));
}

/** Restore a deleted Mini-Blog (offline, with a fresh link name). Its posts come back with it. */
export async function restoreSite(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const ctx = await miniblogAction("/mini-blog", "miniblog.manage");
  const db = tenantDb(ctx.resolved.id);
  const site = UUID_RE.test(siteId) ? await db.textSite.findFirst({ where: { id: siteId, brandId: ctx.brand.id, deletedAt: { not: null } } }) : null;
  if (!site) redirect(withMessage("/mini-blog", "error", "That Mini-Blog is not in the Recycle bin."));
  await db.textSite.updateMany({ where: { id: site.id }, data: { deletedAt: null, status: "draft", slug: await uniqueSiteSlug(ctx.resolved.id, site.name, site.id) } });
  await audit(ctx, "miniblog.site.restored", "text_site", site.id);
  redirect(withMessage(`/mini-blog/${site.id}?tab=settings`, "notice", "Mini-Blog restored. It is offline until you take it live again."));
}

/**
 * Ads tab: the Mini-Blog's ad network codes (AdSense, Taboola, Kevel, custom).
 * Raw HTML/script that runs on the public pages, so miniblog.manage only, and
 * every change is audited. Posts pick which code fills their top and content ads.
 */
export async function saveAdCodes(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const back = `/mini-blog/${siteId}?tab=ads`;
  const ctx = await miniblogAction(back, "miniblog.manage");
  const site = await ownSite(ctx, siteId);
  const current = parseAdCodes(site.adCodes);
  const intent = text(formData, "intent", 40);
  let next: AdCode[] = current;
  if (intent.startsWith("delete:")) {
    const id = intent.slice(7);
    next = current.filter((code) => code.id !== id);
  } else {
    const id = text(formData, "id", 40);
    const name = text(formData, "name", 80);
    const rawNetwork = text(formData, "network", 20);
    const network: AdNetwork = AD_NETWORKS.some((item) => item.id === rawNetwork) ? (rawNetwork as AdNetwork) : "custom";
    const code = String(formData.get("code") ?? "").trim().slice(0, MAX_AD_CODE_LENGTH);
    if (!name || !code) redirect(withMessage(back, "error", "Give the ad zone a name and paste its code."));
    const existing = current.find((item) => item.id === id);
    next = existing ? current.map((item) => (item.id === id ? { ...item, name, network, code } : item)) : [...current, { id: newAdCodeId(name, current), name, network, code }];
    next = parseAdCodes(next);
  }
  await tenantDb(ctx.resolved.id).textSite.updateMany({ where: { id: site.id }, data: { adCodes: next } });
  // Posts that pointed at a removed code fall back to no ad.
  const removed = current.filter((code) => !next.some((item) => item.id === code.id)).map((code) => `code:${code.id}`);
  if (removed.length) {
    const db = tenantDb(ctx.resolved.id);
    await db.textPost.updateMany({ where: { siteId: site.id, topAd: { in: removed } }, data: { topAd: "none" } });
    await db.textPost.updateMany({ where: { siteId: site.id, contentAd: { in: removed } }, data: { contentAd: "none" } });
  }
  await audit(ctx, "miniblog.ads.updated", "text_site", site.id, { codes: next.map((code) => ({ id: code.id, name: code.name, network: code.network, length: code.code.length })) });
  redirect(withMessage(back, "notice", intent.startsWith("delete:") ? "Ad zone removed." : "Ad zone saved."));
}

/** Mini-Blog → App settings: the mediums a Mini-Blog can be (Email, SMS, Push Notification by default). Admins only. */
export async function saveMediums(formData: FormData) {
  const ctx = await miniblogAction("/mini-blog/settings", "miniblog.manage");
  const mediums = mediumsFromText(text(formData, "mediums", 2000));
  await tenantDb(ctx.resolved.id).miniblogSettings.upsert({
    where: { organizationId: ctx.resolved.id },
    create: { organizationId: ctx.resolved.id, mediums, updatedById: ctx.actorId },
    update: { mediums, updatedById: ctx.actorId },
  });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "miniblog.settings.updated", targetType: "miniblog_settings", targetId: ctx.resolved.id, metadata: { mediums } });
  redirect(withMessage("/mini-blog/settings", "notice", "Saved."));
}

/** Upload an image from the post editor. Stored on this Mini-Blog (funnel_assets, kind post_image) and served at /b/<site>/asset/<id>. */
export async function uploadPostImage(formData: FormData): Promise<{ ok: true; src: string } | { ok: false; error: string }> {
  const ctx = await miniblogWriteCtx();
  if (!ctx) return { ok: false, error: "You do not have permission to do that." };
  const siteId = text(formData, "siteId", 40);
  const site = UUID_RE.test(siteId) ? await tenantDb(ctx.resolved.id).textSite.findFirst({ where: { id: siteId, brandId: ctx.brand.id, deletedAt: null } }) : null;
  if (!site) return { ok: false, error: "That Mini-Blog no longer exists." };
  const stored = await storeLogo(ctx.resolved.id, site.id, formData.get("file"));
  if (!stored) return { ok: false, error: "Choose an image first." };
  if ("error" in stored) return { ok: false, error: stored.error };
  await tenantDb(ctx.resolved.id).funnelAsset.updateMany({ where: { id: stored.id }, data: { kind: "post_image" } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.auth.user.id, action: "miniblog.asset.uploaded", targetType: "funnel_asset", targetId: stored.id });
  return { ok: true, src: miniBlogPath(site.slug, `asset/${stored.id}`) };
}

/** Upload an image for a space ad. Stored like post images; returns its id (what the ad keeps) and its path. */
export async function uploadAdImage(formData: FormData): Promise<{ ok: true; id: string; src: string } | { ok: false; error: string }> {
  const result = await uploadPostImage(formData);
  if (!result.ok) return result;
  const id = /asset\/([0-9a-f-]{36})$/i.exec(result.src)?.[1];
  return id ? { ok: true, id, src: result.src } : { ok: false, error: "The image could not be saved." };
}

/**
 * Ads tab → Ad library: add or edit a library ad (name + custom ad). Editing
 * changes every post that uses it, so their tracked links are re-synced.
 * Writers can do this (miniblog.write): library ads are text and images, not code.
 */
export async function saveLibraryAd(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const back = `/mini-blog/${siteId}?tab=ads`;
  const ctx = await miniblogAction(back, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const library = parseAdLibrary(site.adLibrary);
  const id = text(formData, "id", 40);
  const name = text(formData, "name", 80);
  const ad = readCustomJson(formData, "ad", await siteImageIds(ctx.resolved.id, site.id, formData, ["ad"]));
  if (!name || !ad || !hasContent(ad)) redirect(withMessage(`${back}&lib=${id ? encodeURIComponent(id) : "new"}`, "error", "Give the ad a name and some content."));
  const existing = library.find((item) => item.id === id);
  if (!existing && library.length >= MAX_LIBRARY_ADS) redirect(withMessage(back, "error", `The ad library holds up to ${MAX_LIBRARY_ADS} ads. Remove one first.`));
  const savedId = existing ? existing.id : newLibraryId(name, library);
  const next = existing ? library.map((item) => (item.id === id ? { id: item.id, name, ad } : item)) : [...library, { id: savedId, name, ad }];
  const db = tenantDb(ctx.resolved.id);
  await db.textSite.updateMany({ where: { id: site.id }, data: { adLibrary: next } });
  await audit(ctx, existing ? "miniblog.ad_library.updated" : "miniblog.ad_library.added", "text_site", site.id, { id: savedId, name, type: ad.type });
  if (existing) await resyncLibraryLinks(ctx.resolved.id, site.id, savedId, next);
  redirect(withMessage(back, "notice", existing ? "Ad saved. Every post that uses it shows the new version." : "Ad added to the library."));
}

/** Ads tab → remove a library ad. Posts that used it go back to no ad in that slot. */
export async function deleteLibraryAd(formData: FormData) {
  const siteId = text(formData, "siteId", 40);
  const back = `/mini-blog/${siteId}?tab=ads`;
  const ctx = await miniblogAction(back, "miniblog.write");
  const site = await ownSite(ctx, siteId);
  const id = text(formData, "id", 40);
  const library = parseAdLibrary(site.adLibrary);
  const item = library.find((ad) => ad.id === id);
  if (!item) redirect(withMessage(back, "error", "That ad is no longer in the library."));
  const db = tenantDb(ctx.resolved.id);
  await db.textSite.updateMany({ where: { id: site.id }, data: { adLibrary: library.filter((ad) => ad.id !== id) } });
  const value = `lib:${id}`;
  await db.textPost.updateMany({ where: { siteId: site.id, topAd: value }, data: { topAd: "none" } });
  await db.textPost.updateMany({ where: { siteId: site.id, contentAd: value }, data: { contentAd: "none" } });
  await db.textPost.updateMany({ where: { siteId: site.id, bottomAd: value }, data: { bottomAd: "none" } });
  await audit(ctx, "miniblog.ad_library.removed", "text_site", site.id, { id, name: item.name });
  redirect(withMessage(back, "notice", "Ad removed from the library."));
}

/** Posts that show a library ad get tracked links for its (possibly new) URLs. */
async function resyncLibraryLinks(organizationId: string, siteId: string, libraryId: string, library: readonly LibraryAd[]) {
  const value = `lib:${libraryId}`;
  const ad = library.find((item) => item.id === libraryId);
  if (!ad) return;
  const db = tenantDb(organizationId);
  const posts = await db.textPost.findMany({ where: { siteId, deletedAt: null, OR: [{ topAd: value }, { contentAd: value }, { bottomAd: value }] }, select: { id: true, siteId: true, bodyHtml: true, buttonUrl: true, buttonText: true } });
  const adLinks = resolvedAdLinks({ kind: "custom", ad: ad.ad, libraryId });
  for (const post of posts) await syncPostLinks(organizationId, { ...post, adLinks }).catch((error: unknown) => console.error("[miniblog] library link sync failed", post.id, error));
}
