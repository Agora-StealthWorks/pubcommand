import { MiniBlogRichText } from "@/features/miniblog/rich-text";
import { tenantDb } from "@pubcommand/db";
import { Badge, Button, Input, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { agentLabels } from "@/features/agents/data";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { loadMediums, loadSiteForBrand, orgTimezone, siteBranding, statusBadge } from "@/features/miniblog/data";
import { Check, Field, LinkBox, Section, SectionTabs } from "@/features/miniblog/fields";
import { LookEditor } from "@/features/miniblog/look-editor";
import { miniblogAccess } from "@/features/miniblog/guard";
import { publicLinker } from "@/features/domains/public-links";
import { previewScope } from "@/features/miniblog/public";
import { sanitizeRich } from "@/features/miniblog/sanitize";
import { loadPostStats, loadSiteTotals } from "@/features/miniblog/stats";
import { createPost, deleteLibraryAd, deleteSite, restorePost, saveAdCodes, saveLibraryAd, saveSite, setSiteStatus } from "@/features/miniblog/actions";
import { LibraryAdForm } from "@/features/miniblog/ad-fields";
import { miniBlogPath } from "../../../../../../../../../modules/miniblog/paths";
import { AD_NETWORKS, CONTENT_AD_SHORTCODE, networkLabel, parseAdCodes } from "../../../../../../../../../modules/miniblog/ads";
import { customAdSummary, libraryAdStats, parseAdLibrary } from "../../../../../../../../../modules/miniblog/custom-ads";
import { mediumOptions, subscribeKind } from "../../../../../../../../../modules/miniblog/mediums";
import { checkSite, postState } from "../../../../../../../../../modules/miniblog/site";
import { formatPct, type PostStats } from "../../../../../../../../../modules/miniblog/stats";
import { formatDuration } from "../../../../../../../../../modules/miniblog/engagement";
import { LinkClicksTable } from "@/features/miniblog/post-stats";
import { AdPreviewFrame, AdSlotMap } from "@/features/miniblog/ad-preview";
import { emailConsentText, maskEmail, maskPhone } from "../../../../../../../../../modules/miniblog/sms";
import { formatZoned, formatZonedDate } from "../../../../../../../../../modules/miniblog/time";

const TABS = [
  { key: "posts", label: "Posts" },
  { key: "stats", label: "Stats" },
  { key: "settings", label: "Settings" },
  { key: "ads", label: "Ads" },
  { key: "subscribers", label: "Subscribers" },
  { key: "trash", label: "Recycle bin" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const num = (value: number) => value.toLocaleString("en-US");

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white px-3 py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export default async function MiniBlogPage({ params, searchParams }: { params: Promise<{ slug: string; siteId: string }>; searchParams: Promise<{ tab?: string; cat?: string; edit?: string; lib?: string; error?: string; notice?: string }> }) {
  const { slug, siteId } = await params;
  const query = await searchParams;
  const access = await miniblogAccess(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx, canWrite, canManage } = access;
  const site = await loadSiteForBrand(ctx.resolved.id, ctx.brand.id, siteId);
  if (!site) notFound();
  const db = tenantDb(ctx.resolved.id);
  const tab: Tab = TABS.some((item) => item.key === query.tab) ? (query.tab as Tab) : "posts";
  const editorial = ctx.subject.entitledModuleIds.includes("editorial");
  const [timeZone, posts, optinCount, recentOptins, publications, agents, mediums, deletedPosts] = await Promise.all([
    orgTimezone(ctx.resolved.id),
    db.textPost.findMany({ where: { siteId: site.id, deletedAt: null }, orderBy: { publishAt: "desc" }, take: 200 }),
    db.textOptin.count({ where: { siteId: site.id } }),
    tab === "subscribers" ? db.textOptin.findMany({ where: { siteId: site.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, channel: true, phone: true, email: true, createdAt: true } }) : [],
    editorial ? db.calendarPublication.findMany({ where: { brandId: ctx.brand.id, active: true }, orderBy: { sortOrder: "asc" }, select: { code: true, name: true } }) : [],
    agentLabels(ctx.resolved.id),
    loadMediums(ctx.resolved.id),
    tab === "trash" ? db.textPost.findMany({ where: { siteId: site.id, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" }, take: 100 }) : [],
  ]);
  const stats = tab === "posts" || tab === "stats" || tab === "ads" ? await loadPostStats(ctx.resolved.id, posts.map((post) => post.id)) : new Map<string, PostStats>();
  const totals = tab === "stats" ? await loadSiteTotals(ctx.resolved.id, site.id) : null;
  // The Mini-Blog's custom domain when one is Active (Settings → Domains); the PubCommand address only without one.
  const links = await publicLinker({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host });
  const publicUrl = links.url(miniBlogPath(site.slug));
  const previewUrl = links.preview(miniBlogPath(site.slug), previewScope(site.id));
  const badge = statusBadge(site.status);
  const checks = checkSite(site);
  const now = new Date();
  const kind = subscribeKind(site.medium);
  const codes = parseAdCodes(site.adCodes);
  const categoryFilter = query.cat ?? "";
  const shownPosts = posts.filter((post) => (categoryFilter === "" ? true : categoryFilter === "__none" ? !post.category : post.category === categoryFilter));
  const branding = siteBranding(site, ctx.brand.name, publicUrl.replace(/\/(\?.*)?$/, ""));
  const latest = posts[0];
  const editing = codes.find((code) => code.id === query.edit) ?? null;
  const library = parseAdLibrary(site.adLibrary);
  const editingLib = query.lib === "new" ? "new" : (library.find((item) => item.id === query.lib) ?? null);
  const slotUse = (field: "topAd" | "contentAd" | "bottomAd") => {
    const used = posts.filter((post) => post[field] !== "none").length;
    return `${used} of ${posts.length} post${posts.length === 1 ? "" : "s"} use it`;
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/mini-blog" className="text-sm font-semibold text-accent">
            ← Mini-Blogs
          </Link>
          <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight">{site.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Badge tone={badge.tone}>{badge.label}</Badge>
            <Badge tone="accent">{site.medium}</Badge>
            <span>/b/{site.slug}</span>
            <span>·</span>
            <span>{optinCount} subscribers</span>
          </p>
        </div>
        <a href={previewUrl} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
          Preview
        </a>
      </div>
      <Flash error={query.error} notice={query.notice} />
      <SectionTabs label="Mini-Blog sections" active={tab} items={TABS.map((item) => ({ key: item.key, label: item.label, href: `/mini-blog/${site.id}?tab=${item.key}` }))} />

      {tab === "posts" ? (
        <div className="space-y-4">
          {editorial && !site.calendarCode ? (
            <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
              Posts are not going on the Calendar yet. <Link href={`/mini-blog/${site.id}?tab=settings#connections`} className="font-semibold underline">Pick a Calendar publication</Link> in Settings.
            </p>
          ) : null}
          {canWrite ? (
            <form action={createPost} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-end">
              <input type="hidden" name="siteId" value={site.id} />
              <Field label="New post title" htmlFor="post-title" className="flex-1">
                <Input id="post-title" name="title" required maxLength={200} />
              </Field>
              <Button type="submit">Write post</Button>
            </form>
          ) : null}
          {site.postCategories.length ? (
            <nav className="flex flex-wrap items-center gap-1.5 text-sm" aria-label="Filter by category">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">Category</span>
              {[{ key: "", label: "All" }, ...site.postCategories.map((category) => ({ key: category, label: category })), { key: "__none", label: "Uncategorized" }].map((item) => (
                <Link
                  key={item.key || "all"}
                  href={`/mini-blog/${site.id}?tab=posts${item.key ? `&cat=${encodeURIComponent(item.key)}` : ""}`}
                  aria-current={categoryFilter === item.key ? "page" : undefined}
                  className={`inline-flex min-h-9 items-center rounded-full border px-3 font-semibold ${categoryFilter === item.key ? "border-accent bg-[#eef2ff] text-[#1e3a8a]" : "border-line bg-white hover:bg-canvas"}`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          ) : null}
          <div className="rounded-xl border border-line bg-white">
            <TableScroll>
              <table className="w-full min-w-[760px] text-sm">
                <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Post</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Publish time</th>
                    <th className="px-3 py-2.5 text-right">Views</th>
                    <th className="px-3 py-2.5 text-right">Unique</th>
                    <th className="px-3 py-2.5 text-right">Clicks</th>
                    <th className="px-3 py-2.5 text-right">Click rate</th>
                    <th className="px-3 py-2.5 text-right">Avg time</th>
                  </tr>
                </thead>
                <tbody>
                  {shownPosts.map((post) => {
                    const state = statusBadge(postState(post, now));
                    const s = stats.get(post.id);
                    return (
                      <tr key={post.id} className="border-b border-line last:border-0">
                        <td className="max-w-[340px] px-4 py-3">
                          <Link href={`/mini-blog/${site.id}/posts/${post.id}`} className="font-semibold [overflow-wrap:anywhere] hover:text-accent">
                            {post.title}
                          </Link>
                          <span className="block truncate text-xs text-muted">
                            /b/{site.slug}/{post.slug}
                            {post.calendarIssueId ? " · on the Calendar" : ""}
                          </span>
                          {post.category ? <span className="mr-1 mt-1 inline-flex items-center rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-ink">{post.category}</span> : null}
                          {/* Internal only: posts an AI agent wrote, and posts waiting in AI Agents MCP → Approvals. */}
                          {post.createdById && agents.has(post.createdById) ? (
                            <span className="mt-1 inline-flex items-center rounded-full bg-[#dbe7ff] px-2 py-0.5 text-xs font-semibold text-[#1e3a8a]" title={agents.get(post.createdById)!.name}>
                              AI · {agents.get(post.createdById)!.platformLabel}
                            </span>
                          ) : null}
                          {post.status === "pending" ? (
                            <Link href="/agents/approvals" className="ml-1 mt-1 inline-flex items-center rounded-full bg-[#fef0c7] px-2 py-0.5 text-xs font-semibold text-[#b54708]">
                              Waiting for approval
                            </Link>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={state.tone}>{state.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-muted">{formatZoned(post.publishAt, timeZone, { weekday: false })}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{num(s?.views ?? 0)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{num(s?.uniqueViews ?? 0)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{num(s?.clicks ?? 0)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatPct(s?.ctr ?? null)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatDuration(s?.avgActiveMs ?? null)}</td>
                      </tr>
                    );
                  })}
                  {shownPosts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-muted">
                        {posts.length ? "No posts in this category." : "No posts yet."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </TableScroll>
          </div>
          <p className="text-xs text-muted">Unique = different readers. Click rate = readers who clicked ÷ readers who viewed. Avg time = time spent reading. Bots are left out.</p>
        </div>
      ) : null}

      {tab === "stats" && totals ? (
        <div className="space-y-4">
          <Section title="This Mini-Blog" description="Every page: home, posts and the subscribe page. Bots, link scanners and data-center clicks are left out; previews never count.">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              <StatTile label="Page views" value={num(totals.views)} />
              <StatTile label="Unique views" value={num(totals.uniqueViews)} />
              <StatTile label="Link clicks" value={num(totals.clicks)} />
              <StatTile label="Unique clickers" value={num(totals.uniqueClickers)} />
              <StatTile label="Click rate" value={formatPct(totals.ctr)} />
              <StatTile label="Avg time on page" value={formatDuration(totals.avgActiveMs)} />
              <StatTile label="Subscribers" value={num(totals.subscribers)} />
            </dl>
          </Section>
          {posts.map((post) => {
            const s = stats.get(post.id);
            if (!s) return null;
            return (
              <Section
                key={post.id}
                title={post.title}
                description={`${formatZonedDate(post.publishAt, timeZone)} · ${num(s.views)} views · click rate ${formatPct(s.ctr)} · avg time ${formatDuration(s.avgActiveMs)}`}
              >
                <LinkClicksTable stats={{ ...s, links: s.links.slice(0, 3) }} />
                <Link href={`/mini-blog/${site.id}/posts/${post.id}`} className="text-sm font-semibold text-accent">
                  See full stats →
                </Link>
              </Section>
            );
          })}
          {posts.length === 0 ? <p className="text-sm text-muted">No posts yet.</p> : null}
        </div>
      ) : null}

      {tab === "settings" ? (
        <div className="space-y-4">
          <form action={saveSite} encType="multipart/form-data" className="space-y-4">
            <input type="hidden" name="siteId" value={site.id} />
            <fieldset disabled={!canWrite} className="space-y-4">
              <Section title="Mini-Blog">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" htmlFor="name">
                    <Input id="name" name="name" defaultValue={site.name} maxLength={120} required />
                  </Field>
                  <Field label="Link name" htmlFor="slug" hint={`Public link: /b/${site.slug} (old /t/${site.slug} links keep working)`}>
                    <Input id="slug" name="slug" defaultValue={site.slug} maxLength={60} required pattern="[a-z0-9-]+" />
                  </Field>
                  <Field
                    label="Medium"
                    htmlFor="medium"
                    hint={
                      <>
                        How readers get it. Email Mini-Blogs show an email sign-up; every other medium shares posts by link, with no sign-up form. The Calendar names it in each post's notes.{" "}
                        {canManage ? (
                          <Link href="/mini-blog/settings" className="font-semibold text-accent">
                            Edit the list
                          </Link>
                        ) : null}
                      </>
                    }
                  >
                    <select id="medium" name="medium" defaultValue={site.medium} className="pc-control w-full text-sm">
                      {mediumOptions(mediums, site.medium).map((medium) => (
                        <option key={medium} value={medium}>
                          {medium}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Tagline" htmlFor="tagline">
                    <Input id="tagline" name="tagline" defaultValue={site.tagline} maxLength={200} placeholder="One line about what subscribers get" />
                  </Field>
                </div>
                {kind !== "none" ? (
                  <Field label="Subscribe page intro" htmlFor="introHtml">
                    <MiniBlogRichText siteId={site.id} id="introHtml" name="introHtml" defaultValue={site.introHtml} minHeight={120} disabled={!canWrite} />
                  </Field>
                ) : (
                  <input type="hidden" name="introHtml" value={site.introHtml} />
                )}
                <Check name="archivesEnabled" label="Show the archive of older posts (“View Archives” in the T-Letter footer)" defaultChecked={site.archivesEnabled} />
                <Field label="Post categories (internal)" htmlFor="postCategories" hint="One per line, e.g. “Ticker Tuesday”. Tag posts with them and filter the post list. Never shown publicly.">
                  <Textarea id="postCategories" name="postCategories" defaultValue={site.postCategories.join("\n")} className="min-h-20" />
                </Field>
              </Section>
              <Section title="Footer and legal" description="Shown in the footer of every page.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Company name" htmlFor="companyName">
                    <Input id="companyName" name="companyName" defaultValue={site.companyName} maxLength={120} />
                  </Field>
                  <Field label="Privacy-policy link" htmlFor="privacyUrl" hint={kind === "email" ? "Required: it is shown on the email sign-up form." : undefined}>
                    <Input id="privacyUrl" name="privacyUrl" type="url" defaultValue={site.privacyUrl ?? ""} placeholder="https://" />
                  </Field>
                  <Field label="Terms link (optional)" htmlFor="termsUrl">
                    <Input id="termsUrl" name="termsUrl" type="url" defaultValue={site.termsUrl ?? ""} placeholder="https://" />
                  </Field>
                </div>
                <input type="hidden" name="helpContact" value={site.helpContact} />
              </Section>
              {kind === "email" ? (
                <Section title="Email sign-up" description="These fill the consent text on the email sign-up form. Each opt-in stores the exact text it was shown.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Newsletter name" htmlFor="programName">
                      <Input id="programName" name="programName" defaultValue={site.programName} maxLength={120} />
                    </Field>
                    <Field label="Message frequency" htmlFor="messageFrequency" hint="e.g. “Every weekday morning”.">
                      <Input id="messageFrequency" name="messageFrequency" defaultValue={site.messageFrequency} maxLength={120} />
                    </Field>
                  </div>
                  <div className="rounded-lg bg-canvas p-3 text-xs text-muted">
                    <p className="mb-1 font-semibold text-ink">Consent text now:</p>
                    {emailConsentText(site)}
                  </div>
                </Section>
              ) : (
                <>
                  <input type="hidden" name="programName" value={site.programName} />
                  <input type="hidden" name="messageFrequency" value={site.messageFrequency} />
                  <p className="rounded-md border border-line bg-white px-3 py-2 text-sm text-muted">
                    {site.medium} Mini-Blogs have no sign-up form. Readers reach posts by link; only Email Mini-Blogs collect sign-ups.
                  </p>
                </>
              )}
              <Section title="Look" description="Pick a theme, then make it yours. The preview shows the page as visitors will see it.">
                <Check
                  name="followBrand"
                  label="Use the brand look"
                  defaultChecked={site.followBrand}
                  hint={`Header and link colors and the logo come from ${ctx.brand.name}'s branding (Settings → Brands) and update when it changes. The theme, logo size, button color and page background stay yours.`}
                />
                <LookEditor
                  initial={{ theme: site.theme, headerBg: branding.headerBg, accentColor: branding.accentColor, logoHeight: branding.logoHeight, pageBg: site.pageBg, buttonColor: site.buttonColor, borderColor: site.borderColor }}
                  logoSrc={branding.logoSrc}
                  siteName={site.name}
                  companyName={branding.companyName}
                  followBrand={site.followBrand}
                  disabled={!canWrite}
                  sample={
                    latest
                      ? { title: latest.title, date: formatZonedDate(latest.publishAt, timeZone), bodyHtml: sanitizeRich(latest.bodyHtml).replace(/\[\s*content[\s_-]*ad\s*\]/gi, ""), actionToTake: latest.actionToTake, actionSecondary: latest.actionSecondary, buttonText: latest.buttonText }
                      : null
                  }
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Logo upload" htmlFor="logo" hint={site.logoAssetId ? "A logo is uploaded. Upload another to replace it." : "PNG, JPG, WebP or GIF up to 3 MB."}>
                    <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="block w-full text-sm" />
                  </Field>
                  <Field label="…or logo link" htmlFor="logoUrl">
                    <Input id="logoUrl" name="logoUrl" type="url" defaultValue={site.logoUrl ?? ""} placeholder="https://" />
                  </Field>
                </div>
                {site.logoAssetId ? <Check name="removeLogo" label="Remove the uploaded logo" defaultChecked={false} /> : null}
              </Section>
              <div id="connections">
                <Section title="Connections">
                  <Field
                    label="Calendar publication"
                    htmlFor="calendarCode"
                    hint={publications.length ? `Every post becomes one issue under this publication on its publish date, as an Issue (the medium, “${site.medium}”, is in its notes) with its views, clicks and click rate on the issue.` : "No Calendar publications for this brand (or the calendar is off)."}
                  >
                    <select id="calendarCode" name="calendarCode" defaultValue={site.calendarCode ?? ""} className="pc-control w-full text-sm">
                      <option value="">Don't add posts to the calendar</option>
                      {publications.map((publication) => (
                        <option key={publication.code} value={publication.code}>
                          {publication.code} · {publication.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Check name="brainSyncEnabled" label="Teach the brand Brain about published posts" defaultChecked={site.brainSyncEnabled} hint="Post text and aggregate counts only. Never phone numbers or email addresses." />
                </Section>
              </div>
              {canWrite ? <Button type="submit">Save Mini-Blog</Button> : null}
            </fieldset>
          </form>
          <Section title="Go live" description="Errors block going live.">
            <LinkBox label="Public link" value={publicUrl} />
            {checks.errors.length ? (
              <ul className="space-y-1 text-sm text-[#912018]">
                {checks.errors.map((error) => (
                  <li key={error}>✕ {error}</li>
                ))}
              </ul>
            ) : null}
            {checks.warnings.length ? (
              <ul className="space-y-1 text-sm text-[#93370d]">
                {checks.warnings.map((warning) => (
                  <li key={warning}>! {warning}</li>
                ))}
              </ul>
            ) : null}
            {canManage ? (
              <form action={setSiteStatus}>
                <input type="hidden" name="siteId" value={site.id} />
                {site.status === "live" ? (
                  <Button type="submit" name="intent" value="draft" variant="secondary">
                    Take offline
                  </Button>
                ) : (
                  <Button type="submit" name="intent" value="live" disabled={checks.errors.length > 0}>
                    Go live
                  </Button>
                )}
              </form>
            ) : null}
          </Section>
          {canManage ? (
            <Section title="Delete">
              <form action={deleteSite} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="siteId" value={site.id} />
                <Field label={`Type “${site.name}” to delete`} htmlFor="confirm">
                  <Input id="confirm" name="confirm" autoComplete="off" />
                </Field>
                <Button type="submit" variant="danger" className="mb-0.5">
                  Delete Mini-Blog
                </Button>
              </form>
              <p className="text-xs text-muted">A deleted Mini-Blog can be restored from the Recycle bin on the Mini-Blogs page.</p>
            </Section>
          ) : null}
        </div>
      ) : null}

      {tab === "ads" ? (
        <div className="space-y-4">
          <Section
            title="How ads work on this Mini-Blog"
            description="Every post has three ad slots. Writers fill them on each post."
          >
            <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
              <ul className="list-disc space-y-1.5 pl-5 text-sm">
                <li>
                  <strong>Top ad</strong>: above the post.
                </li>
                <li>
                  <strong>Content ad</strong>: inside the post, where the writer clicks “+ Content ad” (it puts {CONTENT_AD_SHORTCODE} in the body).
                </li>
                <li>
                  <strong>Bottom ad</strong>: at the end of the post, above or below “Action to take” (picked on each post).
                </li>
              </ul>
              <AdSlotMap top={slotUse("topAd")} content={slotUse("contentAd")} bottom={slotUse("bottomAd")} />
            </div>
          </Section>
          <Section title="Ad library" description="Ads saved for reuse. Pick one on any post under “From ad library”. Editing an ad here changes it on every post that uses it.">
            {library.length ? (
              <TableScroll>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-semibold">Ad</th>
                      <th className="py-2 pr-3 text-right font-semibold">Posts</th>
                      <th className="py-2 pr-3 text-right font-semibold">Clicks</th>
                      <th className="py-2 pr-3 text-right font-semibold">Click rate</th>
                      {canWrite ? <th className="py-2" /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {library.map((item) => {
                      const perf = libraryAdStats(item, posts, stats);
                      return (
                        <tr key={item.id} className="border-b border-line align-top last:border-0">
                          <td className="py-2 pr-3">
                            <span className="block font-semibold [overflow-wrap:anywhere]">{item.name}</span>
                            <span className="block text-xs text-muted [overflow-wrap:anywhere]">{customAdSummary(item.ad)}</span>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{perf.posts}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{perf.clicks}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{formatPct(perf.ctr)}</td>
                          {canWrite ? (
                            <td className="py-2">
                              <span className="flex justify-end gap-2">
                                <Link href={`/mini-blog/${site.id}?tab=ads&lib=${item.id}#library-ad-form`} className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 font-semibold hover:bg-canvas">
                                  Edit
                                </Link>
                                <form action={deleteLibraryAd}>
                                  <input type="hidden" name="siteId" value={site.id} />
                                  <input type="hidden" name="id" value={item.id} />
                                  <Button type="submit" variant="secondary">
                                    {perf.posts ? `Remove (on ${perf.posts} post${perf.posts === 1 ? "" : "s"})` : "Remove"}
                                  </Button>
                                </form>
                              </span>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <p className="text-sm text-muted">No saved ads yet. Add one here, or name a custom ad under “Save to ad library as” on a post.</p>
            )}
            {library.length ? <p className="text-xs text-muted">Removing an ad also takes it off the posts that use it.</p> : null}
            {canWrite && !editingLib ? (
              <Link href={`/mini-blog/${site.id}?tab=ads&lib=new#library-ad-form`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
                + Add an ad
              </Link>
            ) : null}
            {canWrite && editingLib ? (
              <div id="library-ad-form" className="scroll-mt-4 rounded-lg border border-line p-3">
                <p className="mb-3 text-sm font-semibold">{editingLib === "new" ? "New library ad" : `Edit “${editingLib.name}”`}</p>
                <LibraryAdForm key={editingLib === "new" ? "new" : editingLib.id} action={saveLibraryAd} siteId={site.id} siteSlug={site.slug} item={editingLib === "new" ? null : editingLib} cancelHref={`/mini-blog/${site.id}?tab=ads`} look={branding} />
              </div>
            ) : null}
          </Section>
          <Section title="Saved ad zones" description="Live previews. Some networks only show ads on your live site, so an empty preview can still work.">
            {codes.length ? (
              <ul className="space-y-3">
                {codes.map((code) => {
                  const users = posts.filter((post) => post.topAd === `code:${code.id}` || post.contentAd === `code:${code.id}` || post.bottomAd === `code:${code.id}`);
                  return (
                    <li key={code.id} className="rounded-lg border border-line p-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          <span className="block font-semibold [overflow-wrap:anywhere]">{code.name}</span>
                          <span className="block text-xs text-muted">
                            {networkLabel(code.network)} · used on {users.length} post{users.length === 1 ? "" : "s"}
                            {users.length ? `: ${users.slice(0, 3).map((post) => post.title).join(", ")}${users.length > 3 ? "…" : ""}` : ""}
                          </span>
                        </span>
                        {canManage ? (
                          <span className="flex gap-2">
                            <Link href={`/mini-blog/${site.id}?tab=ads&edit=${code.id}`} className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 font-semibold hover:bg-canvas">
                              Edit
                            </Link>
                            <form action={saveAdCodes}>
                              <input type="hidden" name="siteId" value={site.id} />
                              <Button type="submit" name="intent" value={`delete:${code.id}`} variant="secondary">
                                {users.length ? `Remove (on ${users.length} post${users.length === 1 ? "" : "s"})` : "Remove"}
                              </Button>
                            </form>
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-3">
                        <AdPreviewFrame code={code.code} title={`Preview of ${code.name}`} maxHeight={320} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">No ad zones yet. Custom ads need none: pick “Custom ad” on a post.</p>
            )}
          </Section>
          {canManage ? (
            <Section title={editing ? `Edit “${editing.name}”` : "Add an ad zone"} description="Paste the tag your ad network gives you. It runs as-is on this Mini-Blog's public pages, so only paste code from your ad network.">
              <form action={saveAdCodes} className="space-y-4">
                <input type="hidden" name="siteId" value={site.id} />
                {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" htmlFor="ad-name" hint="Writers pick it by this name, e.g. “Kevel leaderboard”.">
                    <Input id="ad-name" name="name" defaultValue={editing?.name ?? ""} maxLength={80} required />
                  </Field>
                  <Field label="Network" htmlFor="ad-network">
                    <select id="ad-network" name="network" defaultValue={editing?.network ?? "kevel"} className="pc-control w-full text-sm">
                      {AD_NETWORKS.map((network) => (
                        <option key={network.id} value={network.id}>
                          {network.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Code" htmlFor="ad-code" hint="The full tag, including its <script> tags. Use the network's async tag: tags that use document.write cannot load after the page.">
                  <Textarea id="ad-code" name="code" defaultValue={editing?.code ?? ""} className="min-h-40 font-mono text-xs" required spellCheck={false} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit">{editing ? "Save ad zone" : "Add ad zone"}</Button>
                  {editing ? (
                    <Link href={`/mini-blog/${site.id}?tab=ads`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
                      Cancel
                    </Link>
                  ) : null}
                </div>
              </form>
            </Section>
          ) : (
            <p className="text-sm text-muted">Only admins can add or edit ad zones.</p>
          )}
        </div>
      ) : null}

      {tab === "subscribers" ? (
        <div className="space-y-4">
          <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
            Nothing is sent from here. Export the opt-ins (each with its consent text, time and page) to load into your email platform. Phone-number opt-ins listed here were collected before Mini-Blogs stopped collecting them; none are collected now.
          </p>
          <Section title={`${optinCount} opt-ins`} description="Numbers and addresses are masked here; the full list is in the export.">
            {canManage ? (
              <a href={`/mini-blog/${site.id}/optins`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
                Download opt-ins (CSV)
              </a>
            ) : (
              <p className="text-sm text-muted">Only admins can export.</p>
            )}
            <ul className="divide-y divide-line text-sm">
              {recentOptins.map((optin) => (
                <li key={optin.id} className="flex justify-between gap-3 py-2">
                  <span className="font-mono">
                    {optin.channel === "email" && optin.email ? maskEmail(optin.email) : optin.phone ? maskPhone(optin.phone) : "—"}
                    <span className="ml-2 font-sans text-xs uppercase text-muted">{optin.channel === "email" ? "email" : "phone"}</span>
                  </span>
                  <span className="text-muted">{formatZoned(optin.createdAt, timeZone, { weekday: false })}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ) : null}

      {tab === "trash" ? (
        <Section title="Recycle bin" description="Deleted posts stay here and can be restored. A restored post keeps its stats and goes back on the Calendar.">
          {deletedPosts.length ? (
            <ul className="divide-y divide-line text-sm">
              {deletedPosts.map((post) => (
                <li key={post.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{post.title}</span>
                    <span className="block text-xs text-muted">Deleted {formatZoned(post.deletedAt, timeZone, { weekday: false })}</span>
                  </span>
                  {canWrite ? (
                    <form action={restorePost}>
                      <input type="hidden" name="siteId" value={site.id} />
                      <input type="hidden" name="postId" value={post.id} />
                      <Button type="submit" variant="secondary">
                        Restore
                      </Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">The Recycle bin is empty.</p>
          )}
        </Section>
      ) : null}
    </div>
  );
}
