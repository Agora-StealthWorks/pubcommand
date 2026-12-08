"use client";

import { Input, Textarea } from "@pubcommand/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { CONTENT_AD_SHORTCODE, hasContentAd, networkLabel, parseAdChoice, splitAtContentAd, stripContentAd, type AdCode } from "../../../../../modules/miniblog/ads";
import { AdPreviewFrame } from "./ad-preview";
import { BlogHeader, LookRoot, PostArticle, TextAd, type Look } from "./article";
import { Field, Section } from "./fields";
import { MiniBlogRichText } from "./rich-text";

type AdSummary = Pick<AdCode, "id" | "name" | "network" | "code">;

export type PostEditorValues = {
  title: string;
  slug: string;
  publishAt: string;
  category: string;
  tickers: string;
  bodyHtml: string;
  topAd: string;
  topAdText: string;
  topAdLink: string;
  contentAd: string;
  contentAdText: string;
  contentAdLink: string;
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

function ZonePreview({ choice, text, link, codes }: { choice: string; text: string; link: string; codes: readonly AdSummary[] }) {
  const parsed = parseAdChoice(choice);
  if (parsed.kind === "text") return text.trim() ? <TextAd text={text.trim()} href={link.trim() ? "#" : null} /> : null;
  if (parsed.kind === "code") {
    const code = codes.find((item) => item.id === parsed.id);
    return code ? <AdPreviewFrame code={code.code} title={`Ad zone ${code.name}`} /> : null;
  }
  return null;
}

/**
 * One ad slot of a post: no ad, a custom ad written on this post (text and an
 * optional tracked link, the T-Letter top ad), or one of the Mini-Blog's saved
 * ad zones (Kevel, Taboola, AdSense… code from the Ads tab). The choice is
 * submitted as `<prefix>` = none | text | code:<zone id>.
 */
function AdZoneFields({
  prefix,
  label,
  value,
  codes,
  hint,
  adsTabHref,
  onChoice,
  disabled,
}: {
  prefix: "topAd" | "contentAd";
  label: string;
  value: { choice: string; text: string; link: string };
  codes: readonly AdSummary[];
  hint: string;
  adsTabHref: string;
  /** Called with the submitted value (none | text | code:<id>) whenever it changes, for the live preview. */
  onChoice: (value: string) => void;
  disabled?: boolean;
}) {
  const initial = parseAdChoice(value.choice);
  const [mode, setMode] = useState<"none" | "text" | "code">(initial.kind);
  const removedZone = initial.kind === "code" && !codes.some((code) => code.id === initial.id);
  const [zone, setZone] = useState(initial.kind === "code" && !removedZone ? initial.id : (codes[0]?.id ?? ""));
  const submitted = mode === "code" ? (zone ? `code:${zone}` : "none") : mode;
  useEffect(() => onChoice(submitted), [submitted, onChoice]);
  // Shown until the writer picks something else (the select already offers a zone that exists).
  const [missing, setMissing] = useState(removedZone);
  const options: { value: "none" | "text" | "code"; label: string; detail: string }[] = [
    { value: "none", label: "No ad", detail: "Nothing shows here." },
    { value: "text", label: "Custom ad for this post", detail: "Your own text and link, set right here." },
    { value: "code", label: "Saved ad zone", detail: "Kevel, Taboola, AdSense… saved on the Ads tab." },
  ];
  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <p className="text-xs text-muted">{hint}</p>
      <input type="hidden" name={prefix} value={submitted} />
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <label key={option.value} className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${mode === option.value ? "border-accent bg-accent/5" : "border-line bg-white"}`}>
            <input type="radio" name={`${prefix}Mode`} value={option.value} checked={mode === option.value} onChange={() => {
                setMode(option.value);
                setMissing(false);
              }} disabled={disabled} className="mt-1" />
            <span>
              <span className="block font-semibold">{option.label}</span>
              <span className="hidden text-xs text-muted sm:block">{option.detail}</span>
            </span>
          </label>
        ))}
      </div>
      <div className={`grid gap-3 sm:grid-cols-2 ${mode === "text" ? "" : "hidden"}`}>
        <Field label="Ad text" htmlFor={`${prefix}Text`} hint="Two short lines work best. Shown in the light-grey ad box.">
          <Textarea id={`${prefix}Text`} name={`${prefix}Text`} defaultValue={value.text} className="min-h-16" maxLength={400} />
        </Field>
        <Field label="Ad link (optional)" htmlFor={`${prefix}Link`} hint="Clicks are counted as ad clicks in this post's stats.">
          <Input id={`${prefix}Link`} name={`${prefix}Link`} type="url" defaultValue={value.link} placeholder="https://" />
        </Field>
      </div>
      {mode === "code" ? (
        codes.length ? (
          <Field label="Ad zone" htmlFor={`${prefix}Zone`} hint="Clicks inside the zone are counted in this post's stats.">
            <select id={`${prefix}Zone`} value={zone} onChange={(event) => {
                setZone(event.target.value);
                setMissing(false);
              }} disabled={disabled} className="pc-control w-full text-sm">
              {codes.map((code) => (
                <option key={code.id} value={code.id}>
                  {code.name} · {networkLabel(code.network)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-xs text-muted">
            No ad zones saved yet. An admin adds them on the <a href={adsTabHref} className="font-semibold text-accent underline">Ads tab</a> (paste the code from Kevel, Taboola, AdSense…).
          </p>
        )
      ) : null}
      {missing ? <p className="text-xs font-semibold text-[#b54708]">The ad zone this post used was removed. Pick a zone and save, or choose another option.</p> : null}
    </fieldset>
  );
}

/**
 * The post editor: every T-Letter field (title, link name, publish time, internal
 * category and tickers, body with a [content ad] button, top and content ad
 * zones, action box with secondary line and button) and a live preview of the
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
  adCodes: AdSummary[];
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

  const setTopAd = useCallback((topAd: string) => setValues((prev) => (prev.topAd === topAd ? prev : { ...prev, topAd })), []);
  const setContentAd = useCallback((contentAd: string) => setValues((prev) => (prev.contentAd === contentAd ? prev : { ...prev, contentAd })), []);

  const body = previewSafe(values.bodyHtml);
  const contentChoice = parseAdChoice(values.contentAd).kind !== "none";
  const { before, after } = contentChoice ? splitAtContentAd(body) : { before: stripContentAd(body), after: null };
  const shortcodeMissing = contentChoice && !hasContentAd(values.bodyHtml);
  const shortcodeUnused = !contentChoice && hasContentAd(values.bodyHtml);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
      <form ref={form} action={action} onChange={read} onInput={read} className="min-w-0 space-y-4">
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

          <Section title="Ads" description="Two ad slots per post.">
            <AdZoneFields
              prefix="topAd"
              label="Top ad"
              value={{ choice: initial.topAd, text: initial.topAdText, link: initial.topAdLink }}
              onChoice={setTopAd}
              codes={adCodes}
              hint="Shows above the post."
              adsTabHref={`/mini-blog/${siteId}?tab=ads`}
              disabled={!canWrite}
            />
            <AdZoneFields
              prefix="contentAd"
              label="Content ad"
              value={{ choice: initial.contentAd, text: initial.contentAdText, link: initial.contentAdLink }}
              onChoice={setContentAd}
              codes={adCodes}
              hint="Shows inside the post where you click “+ Content ad” in the body's toolbar."
              adsTabHref={`/mini-blog/${siteId}?tab=ads`}
              disabled={!canWrite}
            />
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
          {buttons}
        </fieldset>
      </form>

      <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start" aria-label="Live preview">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Live preview</p>
        <div className="max-h-[80vh] overflow-auto rounded-xl border border-line shadow-sm">
          <LookRoot look={look}>
            <BlogHeader look={look} logoSrc={logoSrc} name={siteName} href={null} />
            <div className="mb-wrap">
              <div className="mb-stack">
                <ZonePreview choice={values.topAd} text={values.topAdText} link={values.topAdLink} codes={adCodes} />
                <PostArticle
                  look={look}
                  date={formatPreviewDate(values.publishAt)}
                  title={values.title}
                  bodyBefore={before}
                  bodyAfter={after}
                  contentAd={<ZonePreview choice={values.contentAd} text={values.contentAdText} link={values.contentAdLink} codes={adCodes} />}
                  actionToTake={values.actionToTake || null}
                  actionSecondary={values.actionSecondary || null}
                  button={values.buttonText.trim() && values.buttonUrl.trim() ? { text: values.buttonText, href: "#" } : null}
                />
              </div>
            </div>
          </LookRoot>
        </div>
        <p className="mt-2 text-xs text-muted">Links do not count clicks here. Ad zones run in a safe preview frame; some networks only fill ads on the live page.</p>
      </aside>
    </div>
  );
}
