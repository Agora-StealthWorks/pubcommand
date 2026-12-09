import { tenantDb } from "@pubcommand/db";
import { cleanAdLibrary, cleanCustomAdJson } from "@/features/miniblog/ad-html";
import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { UUID_RE, loadSiteForBrand, orgTimezone, siteBranding, statusBadge } from "@/features/miniblog/data";
import { LinkBox, Section } from "@/features/miniblog/fields";
import { miniblogAccess } from "@/features/miniblog/guard";
import { publicLinker } from "@/features/domains/public-links";
import { previewScope } from "@/features/miniblog/public";
import { PostEditorForm } from "@/features/miniblog/post-editor";
import { loadOnePostStats, loadPostTraffic } from "@/features/miniblog/stats";
import { PostStatsPanel } from "@/features/miniblog/post-stats";
import { can } from "@pubcommand/core";
import { deletePost, savePost } from "@/features/miniblog/actions";
import { miniBlogPath } from "../../../../../../../../../../../modules/miniblog/paths";
import { parseAdCodes } from "../../../../../../../../../../../modules/miniblog/ads";
import { parseBottomPosition } from "../../../../../../../../../../../modules/miniblog/custom-ads";
import { postState } from "../../../../../../../../../../../modules/miniblog/site";
import { formatZoned, utcToZonedLocal, zoneLabel } from "../../../../../../../../../../../modules/miniblog/time";

export default async function MiniBlogPostEditor({ params, searchParams }: { params: Promise<{ slug: string; siteId: string; postId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, siteId, postId } = await params;
  const query = await searchParams;
  const access = await miniblogAccess(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx, canWrite, canPublish } = access;
  const site = await loadSiteForBrand(ctx.resolved.id, ctx.brand.id, siteId);
  if (!site || !UUID_RE.test(postId)) notFound();
  const post = await tenantDb(ctx.resolved.id).textPost.findFirst({ where: { id: postId, siteId: site.id, deletedAt: null } });
  if (!post) notFound();
  const timeZone = await orgTimezone(ctx.resolved.id);
  const state = postState(post, new Date());
  const badge = statusBadge(state);
  // The Mini-Blog's custom domain when one is Active; the PubCommand address only without one.
  const links = await publicLinker({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host });
  const siteUrl = links.url(miniBlogPath(site.slug)).replace(/\/(\?.*)?$/, "");
  const publicUrl = links.url(miniBlogPath(site.slug, post.slug));
  const previewUrl = links.preview(miniBlogPath(site.slug, post.slug), previewScope(site.id));
  const [stats, traffic] = await Promise.all([loadOnePostStats(ctx.resolved.id, post.id), loadPostTraffic(ctx.resolved.id, post.id)]);
  const canSeeFunnelsSettings = ctx.subject.entitledModuleIds.includes("funnels") && can(ctx.subject, "funnels.publish", ctx.scope);
  const branding = siteBranding(site, ctx.brand.name, siteUrl);
  const codes = parseAdCodes(site.adCodes).map(({ id, name, network, code }) => ({ id, name, network, code }));

  const buttons = (
    <div className="flex flex-wrap gap-2">
      {canWrite ? (
        <Button type="submit" name="intent" value="save" className="min-w-36">
          {state === "draft" ? "Save draft" : "Save changes"}
        </Button>
      ) : null}
      {canPublish && state === "draft" ? (
        <Button type="submit" name="intent" value="publish" variant="secondary">
          Publish (or schedule)
        </Button>
      ) : null}
      {canPublish && state !== "draft" ? (
        <Button type="submit" name="intent" value="unpublish" variant="secondary">
          Back to draft
        </Button>
      ) : null}
    </div>
  );

  return (
    <div>
      <Link href={`/mini-blog/${site.id}`} className="text-sm font-semibold text-accent">
        ← {site.name}
      </Link>
      <h1 className="mb-1 mt-1 break-words text-2xl font-semibold tracking-tight">{post.title}</h1>
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <Badge tone="accent">{site.medium}</Badge>
        {post.calendarIssueId ? (
          <Link href={`/editorial/issues/${post.calendarIssueId}`} className="font-semibold text-accent">
            On the Calendar →
          </Link>
        ) : null}
      </p>
      <Flash error={query.error} notice={query.notice} />
      <PostEditorForm
        key={post.updatedAt.toISOString()}
        action={savePost}
        siteId={site.id}
        postId={post.id}
        siteSlug={site.slug}
        initial={{
          title: post.title,
          slug: post.slug,
          publishAt: utcToZonedLocal(post.publishAt, timeZone),
          category: post.category ?? "",
          tickers: post.tickers ?? "",
          bodyHtml: post.bodyHtml,
          actionToTake: post.actionToTake ?? "",
          actionSecondary: post.actionSecondary ?? "",
          buttonText: post.buttonText ?? "",
          buttonUrl: post.buttonUrl ?? "",
        }}
        look={branding}
        logoSrc={branding.logoSrc}
        siteName={site.name}
        categories={site.postCategories}
        adCodes={codes}
        library={cleanAdLibrary(site.adLibrary)}
        ads={{
          top: { choice: post.topAd, text: post.topAdText, link: post.topAdLink, custom: cleanCustomAdJson(post.topAdCustom) },
          content: { choice: post.contentAd, text: post.contentAdText, link: post.contentAdLink, custom: cleanCustomAdJson(post.contentAdCustom) },
          bottom: { choice: post.bottomAd, text: post.bottomAdText, link: post.bottomAdLink, custom: cleanCustomAdJson(post.bottomAdCustom) },
        }}
        bottomPosition={parseBottomPosition(post.bottomAdPosition)}
        zoneLabel={zoneLabel(post.publishAt, timeZone)}
        canWrite={canWrite}
        buttons={buttons}
      />
      <div className="mt-6">
        <PostStatsPanel
          stats={stats}
          traffic={traffic.tables}
          trackedParams={traffic.trackedParams}
          canSeeFunnelsSettings={canSeeFunnelsSettings}
          reset={{ siteId: site.id, postId: post.id, resetLabel: post.statsResetAt ? formatZoned(post.statsResetAt, timeZone, { year: true }) : null, canWrite }}
        />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Section title="Links">
          <LinkBox label={state === "published" ? "Public link" : "Public link (after publishing)"} value={publicUrl} />
          <a href={previewUrl} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
            Preview post
          </a>
        </Section>
        {canWrite ? (
          <Section title="Delete">
            <form action={deletePost}>
              <input type="hidden" name="siteId" value={site.id} />
              <input type="hidden" name="postId" value={post.id} />
              <Button type="submit" variant="danger">
                Delete post
              </Button>
            </form>
            <p className="text-xs text-muted">It goes to the Recycle bin and can be restored. Its Calendar issue is removed unless it was already Sent.</p>
          </Section>
        ) : null}
      </div>
    </div>
  );
}
