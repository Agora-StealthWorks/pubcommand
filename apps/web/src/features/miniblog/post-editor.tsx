"use client";

import { SitePreview } from "./site-preview";
import { Input, Textarea } from "@pubcommand/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { CONTENT_AD_SHORTCODE, hasContentAd, parseAdChoice, splitAtContentAd, stripContentAd } from "../../../../../modules/miniblog/ads";
import type { AdSlot, BottomPosition, LibraryAd } from "../../../../../modules/miniblog/custom-ads";
import { miniBlogPath } from "../../../../../modules/miniblog/paths";
import { AdSlotFields, SlotPreview, initialSlot, type AdZoneSummary, type SlotState } from "./ad-fields";
import { BlogHeader, LookRoot, PostArticle, type Look } from "./article";
import { Field, Section } from "./fields";
import { MiniBlogRichText } from "./rich-text";

/** A slot as stored on the post: the choice, the text ad columns and the space ad / stack JSON. */
export type PostSlotValues = { choice: string; text: string | null; link: string | null; custom: unknown };

export type PostEditorValues = {
  title: string;
  slug: string;
  publishAt: string;
  category: string;
  tickers: string;
  bodyHtml: string;
  actionToTake: string;
  actionSecondary: string;
  buttonText: string;
  buttonUrl: string;
};

/** The live preview runs in the author's own browser; still drop script and event handlers from HTML typed in the HTML view. */
function previewSafe(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|form)[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|object|embed|form)\b[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function formatPreviewDate(local: string): string {
  const date = local ? new Date(`${local}:00`) : new Date();
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

/** The sticky bar at the bottom of the post form: save state and the Save / Publish buttons (off while saving). */
function SaveBar({ dirty, canWrite, children }: { dirty: boolean; canWrite: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  const status = pending ? "Saving…" : dirty ? "Unsaved changes" : canWrite ? "All changes saved" : "";
  return (
    <div className="sticky bottom-0 z-20 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white/95 px-3 py-3 shadow-[0_-6px_16px_rgba(16,24,40,0.08)] backdrop-blur">
      <p role="status" className={`text-sm font-semibold ${pending ? "text-muted" : dirty ? "inline-flex items-center gap-1.5 rounded-full bg-[#fffaeb] px-2.5 py-0.5 text-[#b54708]" : "text-muted"}`}>
        {status}
      </p>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </div>
  );
}

/**
 * The post editor: every T-Letter field (title, link name, publish time, internal
 * category and tickers, body with a [content ad] button, the top, content and
 * bottom ad slots, action box with secondary line and button) and a live preview of the
 * public page in the Mini-Blog's look.
 */
export function PostEditorForm({
  action,
  siteId,
  postId,
  siteSlug,
  initial,
  look,
  logoSrc,
  siteName,
  categories,
  adCodes,
  library,
  ads,
  bottomPosition,
  zoneLabel,
  canWrite,
  buttons,
}: {
  action: (formData: FormData) => void | Promise<void>;
  siteId: string;
  postId: string;
  siteSlug: string;
  initial: PostEditorValues;
  look: Look;
  logoSrc: string | null;
  siteName: string;
  categories: string[];
  adCodes: AdZoneSummary[];
  library: LibraryAd[];
  ads: Record<AdSlot, PostSlotValues>;
  bottomPosition: BottomPosition;
  zoneLabel: string;
  canWrite: boolean;
  buttons: React.ReactNode;
}) {
  const [values, setValues] = useState(initial);
  const form = useRef<HTMLFormElement>(null);
  const read = () => {
    if (!form.current) return;
    const data = new FormData(form.current);
    setValues((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(prev) as (keyof PostEditorValues)[]) {
        if (key === "bodyHtml") continue;
        const value = data.get(key);
        if (typeof value === "string") next[key] = value;
      }
      return next;
    });
  };

  // Unsaved changes: anything changed since the form loaded (the page remounts it after each save).
  // Closing or reloading the page asks first.
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const touched = () => setDirty(true);

  const [slots] = useState(() => ({
    top: initialSlot(ads.top.choice, ads.top.text, ads.top.link, ads.top.custom),
    content: initialSlot(ads.content.choice, ads.content.text, ads.content.link, ads.content.custom),
    bottom: initialSlot(ads.bottom.choice, ads.bottom.text, ads.bottom.link, ads.bottom.custom),
  }));
  const [top, setTop] = useState<SlotState>(slots.top);
  const [content, setContent] = useState<SlotState>(slots.content);
  const [bottom, setBottom] = useState<SlotState>(slots.bottom);
  const [position, setPosition] = useState<BottomPosition>(bottomPosition);
  // "Swap with": each slot starts from `seeds`; swapping trades two slots' current ads and remounts them.
  const [seeds, setSeeds] = useState({ top: slots.top, content: slots.content, bottom: slots.bottom, round: 0 });
  const current: Record<AdSlot, SlotState> = { top, content, bottom };
  const swap = (a: AdSlot, b: AdSlot) => {
    setSeeds((seed) => ({ ...seed, [a]: current[b], [b]: current[a], round: seed.round + 1 }));
    setDirty(true);
  };
  const swapsFor = (slot: AdSlot) =>
    (["top", "content", "bottom"] as const)
      .filter((other) => other !== slot)
      .map((other) => ({ label: other === "top" ? "Top ad" : other === "content" ? "Content ad" : "Bottom ad", onSwap: () => swap(slot, other) }));
  // A slot reports its state on mount too: only a real difference from what loaded is a change.
  const slotChange = useCallback(
    (key: AdSlot, set: (state: SlotState) => void) => (state: SlotState) => {
      set(state);
      if (JSON.stringify(state) !== JSON.stringify(slots[key])) setDirty(true);
    },
    [slots],
  );
  const onTop = useMemo(() => slotChange("top", setTop), [slotChange]);
  const onContent = useMemo(() => slotChange("content", setContent), [slotChange]);
  const onBottom = useMemo(() => slotChange("bottom", setBottom), [slotChange]);
  const onPosition = (value: BottomPosition) => {
    setPosition(value);
    touched();
  };
  const assetBase = miniBlogPath(siteSlug, "asset");
  const imageSrc = useCallback((id: string) => `${assetBase}/${id}`, [assetBase]);
  const adsTabHref = `/mini-blog/${siteId}?tab=ads`;
  const preview = (state: SlotState) => <SlotPreview state={state} library={library} codes={adCodes} imageSrc={imageSrc} />;

  const body = previewSafe(values.bodyHtml);
  const contentChoice = parseAdChoice(content.choice).kind !== "none";
  const { before, after } = contentChoice ? splitAtContentAd(body) : { before: stripContentAd(body), after: null };
  const shortcodeMissing = contentChoice && !hasContentAd(values.bodyHtml);
  const shortcodeUnused = !contentChoice && hasContentAd(values.bodyHtml);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
      <form
        ref={form}
        action={action}
        onChange={() => {
          read();
          touched();
        }}
        onInput={() => {
          read();
          touched();
        }}
        className="min-w-0 space-y-4"
      >
        <input type="hidden" name="siteId" value={siteId} />
        <input type="hidden" name="postId" value={postId} />
        <fieldset disabled={!canWrite} className="space-y-4">
          <Section title="Post">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title" htmlFor="title" className="sm:col-span-2">
                <Input id="title" name="title" defaultValue={initial.title} maxLength={200} required />
              </Field>
              <Field label="Link name" htmlFor="slug" hint={`/b/${siteSlug}/${values.slug || initial.slug}`}>
                <Input id="slug" name="slug" defaultValue={initial.slug} maxLength={80} pattern="[a-z0-9-]+" />
              </Field>
              <Field label={`Publish time (${zoneLabel})`} htmlFor="publishAt" hint="A future time schedules the post; it stays hidden until then. The Calendar issue goes on this date.">
                <Input id="publishAt" name="publishAt" type="datetime-local" defaultValue={initial.publishAt} required />
              </Field>
              <Field label="Category (internal)" htmlFor="category" hint={categories.length ? "Never shown on the public page." : "Add categories in Settings to tag posts."}>
                <select id="category" name="category" defaultValue={initial.category} className="pc-control w-full text-sm" disabled={!categories.length}>
                  <option value="">None</option>
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Ticker(s) (internal)" htmlFor="tickers" hint="e.g. NVDA or NVDA, AMD. Copied to the Calendar issue; never public.">
                <Input id="tickers" name="tickers" defaultValue={initial.tickers} maxLength={120} className="font-mono uppercase" />
              </Field>
            </div>
            <Field
              label="Body"
              htmlFor="bodyHtml"
              hint={
                <>
                  Every link counts clicks for this post.
                </>
              }
            >
              <MiniBlogRichText
                siteId={siteId}
                id="bodyHtml"
                name="bodyHtml"
                defaultValue={initial.bodyHtml}
                disabled={!canWrite}
                onChange={(html) => setValues((prev) => ({ ...prev, bodyHtml: html }))}
                inserts={[{ label: "+ Content ad", text: CONTENT_AD_SHORTCODE, title: "Insert the [content ad] zone here" }]}
              />
            </Field>
          </Section>

          <Section title="Ads" description="Three ad slots per post.">
            <AdSlotFields key={`top-${seeds.round}`} swaps={swapsFor("top")} slot="top" field="topAd" label="Top ad" hint="Shows above the post." initial={seeds.top} onChange={onTop} codes={adCodes} library={library} siteId={siteId} imageSrc={imageSrc} adsTabHref={adsTabHref} disabled={!canWrite} />
            <AdSlotFields key={`content-${seeds.round}`} swaps={swapsFor("content")} slot="content" field="contentAd" label="Content ad" hint="Shows inside the post where you click “+ Content ad” in the body's toolbar." initial={seeds.content} onChange={onContent} codes={adCodes} library={library} siteId={siteId} imageSrc={imageSrc} adsTabHref={adsTabHref} disabled={!canWrite} />
            <AdSlotFields key={`bottom-${seeds.round}`} swaps={swapsFor("bottom")} slot="bottom" field="bottomAd" label="Bottom ad" hint="Shows at the end of the post, above or below “Action to take”." initial={seeds.bottom} onChange={onBottom} codes={adCodes} library={library} siteId={siteId} imageSrc={imageSrc} adsTabHref={adsTabHref} disabled={!canWrite} position={position} onPosition={onPosition} />
            {shortcodeMissing ? <p className="text-xs font-semibold text-[#b54708]">A content ad is picked but the body has no {CONTENT_AD_SHORTCODE}. Click “+ Content ad” in the toolbar where it should go.</p> : null}
            {shortcodeUnused ? <p className="text-xs text-muted">The body has {CONTENT_AD_SHORTCODE} but no content ad is picked, so nothing shows there.</p> : null}
          </Section>

          <Section title="Action to take box" description="Leave it empty to hide the box. The button shows only with both text and a link.">
            <Field label="Action to take" htmlFor="actionToTake">
              <Textarea id="actionToTake" name="actionToTake" defaultValue={initial.actionToTake} className="min-h-16" placeholder="e.g. Buy XYZ under $50." />
            </Field>
            <Field label="Secondary line (optional)" htmlFor="actionSecondary" hint="Small italic line under the action.">
              <Input id="actionSecondary" name="actionSecondary" defaultValue={initial.actionSecondary} maxLength={300} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Button text" htmlFor="buttonText">
                <Input id="buttonText" name="buttonText" defaultValue={initial.buttonText} maxLength={60} />
              </Field>
              <Field label="Button link" htmlFor="buttonUrl">
                <Input id="buttonUrl" name="buttonUrl" type="url" defaultValue={initial.buttonUrl} placeholder="https://" />
              </Field>
            </div>
          </Section>
          <SaveBar dirty={dirty} canWrite={canWrite}>
            {buttons}
          </SaveBar>
        </fieldset>
      </form>

      <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start" aria-label="Live preview">
        <SitePreview label="Live preview" maxHeight="80vh">
          <LookRoot look={look}>
            <BlogHeader look={look} logoSrc={logoSrc} name={siteName} href={null} />
            <div className="mb-wrap">
              <div className="mb-stack">
                {preview(top)}
                <PostArticle
                  look={look}
                  date={formatPreviewDate(values.publishAt)}
                  title={values.title}
                  bodyBefore={before}
                  bodyAfter={after}
                  contentAd={preview(content)}
                  bottomAd={parseAdChoice(bottom.choice).kind === "none" ? null : preview(bottom)}
                  bottomPosition={position}
                  actionToTake={values.actionToTake || null}
                  actionSecondary={values.actionSecondary || null}
                  button={values.buttonText.trim() && values.buttonUrl.trim() ? { text: values.buttonText, href: "#" } : null}
                />
              </div>
            </div>
          </LookRoot>
        </SitePreview>
        <p className="mt-2 text-xs text-muted">Shown at the page's real width, scaled to fit. Links do not count clicks here. Ad zones run in a safe preview frame; some networks only fill ads on the live page.</p>
      </aside>
    </div>
  );
}
