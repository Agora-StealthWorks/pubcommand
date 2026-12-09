import type { ReactNode } from "react";
import { cleanCustomAd } from "./ad-html";
import { RichContentStyles } from "@/components/rich-text-editor/content-css";
import { parseAdCodes, resolveAd, splitAtContentAd, stripContentAd, type ResolvedAd } from "../../../../../modules/miniblog/ads";
import { parseAdLibrary, parseBottomPosition, type AdSlot } from "../../../../../modules/miniblog/custom-ads";
import { rewriteLinks } from "../../../../../modules/miniblog/links";
import { subscribeKind } from "../../../../../modules/miniblog/mediums";
import { emailComplianceLines } from "../../../../../modules/miniblog/sms";
import { formatZonedDate } from "../../../../../modules/miniblog/time";
import { AdCodeSlot, ArchiveCard, BlogHeader, CustomAdView, LookRoot, PostArticle, SubscribeBox, TLetterFooter, type AdLinks, type ArchiveLink } from "./article";
import type { Branding, PostRow, SiteRow } from "./data";
import { MiniBlogTracker } from "./tracker";
import { sanitizeRich } from "./sanitize";

/** Typography for sanitized rich text on the subscribe page intro. */
export const RICH =
  "[&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-lg [&_h3]:font-bold [&_img]:h-auto [&_img]:max-w-full [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-3 [&_ul]:list-disc [&_ul]:pl-5 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0";

/** The legal lines under an email Mini-Blog (none for other mediums: they have no sign-up form). */
function legalLines(site: SiteRow): string[] {
  return subscribeKind(site.medium) === "email" ? emailComplianceLines(site) : [];
}

/**
 * The public page frame: centered logo header, content and the footer for the
 * theme (T-Letter row with the archive folded under it, or the classic footer).
 * `archives` only feeds the T-Letter footer; classic pages show <ArchiveCard> in the content.
 */
export function BlogShell({
  site,
  branding,
  base,
  children,
  preview,
  archives = [],
  pixel,
  postId = null,
  engage = false,
}: {
  site: SiteRow;
  branding: Branding;
  base: string;
  children: ReactNode;
  preview?: boolean;
  archives?: ArchiveLink[];
  /** The view pixel (`<base>/px`); null = do not count this page. */
  pixel?: string | null;
  /** The post on the page: its views, time on page, scroll and ad-zone clicks are counted. */
  postId?: string | null;
  /** Measure time on page, scroll and ad-zone clicks (a post's own page). */
  engage?: boolean;
}) {
  const lines = legalLines(site);
  const year = new Date().getFullYear();
  const links = (
    <>
      {branding.privacyUrl ? (
        <a href={branding.privacyUrl} target="_blank" rel="noopener noreferrer">
          Privacy policy
        </a>
      ) : null}
      {branding.termsUrl ? (
        <a href={branding.termsUrl} target="_blank" rel="noopener noreferrer">
          Terms
        </a>
      ) : null}
    </>
  );
  return (
    <LookRoot look={branding} className="min-h-screen">
      <RichContentStyles />
      {preview ? <div className="bg-[#fef0c7] px-4 py-2 text-center text-xs font-semibold text-[#93370d]">Preview. This Mini-Blog is {site.status === "live" ? "live" : "not live yet"}; visitors cannot see drafts or scheduled posts.</div> : null}
      <BlogHeader look={branding} logoSrc={branding.logoSrc} name={site.name} href={base || "/"} />
      <main className="mb-wrap">
        <div className="mb-stack">{children}</div>
        {branding.theme.footer === "tletter" ? (
          <div style={{ marginTop: 26 }}>
            <TLetterFooter siteName={site.name} companyName={branding.companyName} archives={site.archivesEnabled ? archives : []} />
            {lines.length || branding.privacyUrl || branding.termsUrl ? (
              <div className="mb-legal">
                {lines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                {branding.privacyUrl || branding.termsUrl ? <p>{links}</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </main>
      {branding.theme.footer === "classic" ? (
        <footer className="mb-classic-foot">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p>
            <span>
              © {year} {branding.companyName}
            </span>
            {links}
          </p>
        </footer>
      ) : null}
      {/* First-party tracker: views, unique visitors, time on page, scroll, UTMs and ad-zone clicks; previews never count. */}
      {pixel && !preview ? (
        <>
          <MiniBlogTracker pixel={pixel} postId={postId} engage={engage} />
          <noscript>
            <img src={`${pixel}${postId ? `?p=${postId}` : ""}`} alt="" width={1} height={1} style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }} />
          </noscript>
        </>
      ) : null}
    </LookRoot>
  );
}

/** The email sign-up card. Every other medium (SMS, Push, custom) shows nothing: there is no SMS sign-up. */
export function SubscribeCard({ site, base }: { site: SiteRow; branding?: Branding; base: string }) {
  if (subscribeKind(site.medium) !== "email") return null;
  return <SubscribeBox title={`Get ${site.programName || site.name} by email`} tagline={site.tagline} href={`${base}/subscribe`} cta="Subscribe by email" />;
}

function AdZone({ ad, links, label, postKey }: { ad: ResolvedAd; links: AdLinks; label: string; postKey?: string }) {
  if (!ad) return null;
  if (ad.kind === "custom") return <CustomAdView ad={cleanCustomAd(ad.ad)} links={links} />;
  return <AdCodeSlot key={`${label}:${ad.code.id}:${postKey ?? ""}`} html={ad.code.code} label={`${label}:${ad.code.id}`} />;
}

/** Tracked links (stored URL → /go/ path) and image paths for a post's custom ads. */
function adLinks(base: string, hrefs?: Map<string, string>): AdLinks {
  return { href: (url) => hrefs?.get(url) ?? url, imageSrc: (id) => `${base}/asset/${id}` };
}

/** What fills one of a post's ad slots. */
export function postSlotAd(post: PostRow, site: SiteRow, slot: AdSlot): ResolvedAd {
  const codes = parseAdCodes(site.adCodes);
  const library = parseAdLibrary(site.adLibrary);
  if (slot === "top") return resolveAd(post.topAd, { text: post.topAdText, link: post.topAdLink, custom: post.topAdCustom }, codes, library);
  if (slot === "content") return resolveAd(post.contentAd, { text: post.contentAdText, link: post.contentAdLink, custom: post.contentAdCustom }, codes, library);
  return resolveAd(post.bottomAd, { text: post.bottomAdText, link: post.bottomAdLink, custom: post.bottomAdCustom }, codes, library);
}

/** The top ad for a post (above its card). */
export function TopAd({ post, site, base, hrefs }: { post: PostRow; site: SiteRow; base: string; hrefs?: Map<string, string> }) {
  return <AdZone ad={postSlotAd(post, site, "top")} links={adLinks(base, hrefs)} label="top" postKey={post.id} />;
}

/** A post. `hrefs` (stored URL → tracked /go/ path) turns its links into counted links. */
export function PostBody({ post, site, base, branding, timeZone, hrefs }: { post: PostRow; site: SiteRow; base: string; branding: Branding; timeZone: string; hrefs?: Map<string, string> }) {
  const clean = sanitizeRich(post.bodyHtml);
  const html = hrefs?.size ? rewriteLinks(clean, (url) => hrefs.get(url) ?? null) : clean;
  const links = adLinks(base, hrefs);
  const contentAd = postSlotAd(post, site, "content");
  const bottomAd = postSlotAd(post, site, "bottom");
  const { before, after } = contentAd ? splitAtContentAd(html) : { before: stripContentAd(html), after: null };
  const buttonHref = post.buttonUrl ? hrefs?.get(post.buttonUrl.trim()) ?? post.buttonUrl : null;
  return (
    <PostArticle
      look={branding}
      date={formatZonedDate(post.publishAt, timeZone)}
      title={post.title}
      bodyBefore={before}
      bodyAfter={after}
      contentAd={<AdZone ad={contentAd} links={links} label="content" postKey={post.id} />}
      actionToTake={post.actionToTake}
      actionSecondary={post.actionSecondary}
      button={post.buttonText && buttonHref ? { text: post.buttonText, href: buttonHref } : null}
      bottomAd={bottomAd ? <AdZone ad={bottomAd} links={links} label="bottom" postKey={post.id} /> : null}
      bottomPosition={parseBottomPosition(post.bottomAdPosition)}
    />
  );
}

export { ArchiveCard };
