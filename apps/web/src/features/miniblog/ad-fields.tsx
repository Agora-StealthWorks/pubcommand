"use client";

import { SitePreview } from "./site-preview";
import { Button, Input, Textarea } from "@pubcommand/ui";
import { RichTextEditor } from "@/components/rich-text-editor";
import { HexColorField } from "@/components/hex-color-input";
import { useEffect, useRef, useState } from "react";
import { networkLabel, parseAdChoice, type AdCode } from "../../../../../modules/miniblog/ads";
import {
  CUSTOM_AD_TYPES,
  CUSTOM_AD_TYPE_LABEL,
  MAX_STACK_ITEMS,
  customAdSummary,
  emptyCustomAd,
  type TextAdLook,
  adPlainText,
  MAX_AD_HTML,
  type ButtonWidth,
  adTextToHtml,
  spaceText,
  hasContent,
  parseCustomAd,
  BORDER_WIDTHS,
  DEFAULT_AD_STYLE,
  DEFAULT_BORDER_WIDTH,
  DEFAULT_HEADLINE_SIZE,
  DEFAULT_TEXT_SIZE,
  HEADLINE_SIZES,
  TEXT_SIZES,
  adStyle,
  type AdAlign,
  type AdBox,
  type AdSlot,
  type BottomPosition,
  type CustomAd,
  type CustomAdType,
  type LibraryAd,
  type SpaceItem,
  type SpaceLayout,
} from "../../../../../modules/miniblog/custom-ads";
import { miniBlogPath } from "../../../../../modules/miniblog/paths";
import { uploadAdImage } from "./actions";
import { AdPreviewFrame } from "./ad-preview";
import { CustomAdView, LookRoot, type AdLinks, type Look } from "./article";
import { Field } from "./fields";

export type AdZoneSummary = Pick<AdCode, "id" | "name" | "network" | "code">;

/** What a slot holds in the editor: the submitted choice and the custom ad being written. */
export type SlotState = { choice: string; custom: CustomAd };

type Mode = "none" | "custom" | "lib" | "code";

/** The custom ad a slot starts with: the post's text ad columns or its stored space ad / stack. */
export function initialSlot(choice: string, text: string | null, link: string | null, custom: unknown): SlotState {
  const parsed = parseAdChoice(choice);
  const stored = parseCustomAd(custom);
  if (parsed.kind === "custom" && parsed.type === "text") return { choice, custom: { type: "text", text: text ?? "", link, sponsor: stored?.type === "text" ? (stored.sponsor ?? "") : "", look: stored?.type === "text" ? (stored.look ?? "box") : "box" } };
  if (parsed.kind === "custom" && stored && stored.type === parsed.type) return { choice, custom: stored };
  return { choice, custom: text ? { type: "text", text, link } : (stored ?? emptyCustomAd("text")) };
}

/** Image upload for a space ad: stored on the Mini-Blog, kept by id. */
function ImagePicker({ siteId, imageId, imageSrc, onChange, disabled }: { siteId: string; imageId: string | null; imageSrc: (id: string) => string; onChange: (id: string | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.set("siteId", siteId);
    body.set("file", file);
    const result = await uploadAdImage(body).catch(() => ({ ok: false as const, error: "The upload failed. Try again." }));
    setBusy(false);
    if (result.ok) onChange(result.id);
    else setError(result.error);
    if (input.current) input.current.value = "";
  };
  return (
    <div className="flex items-start gap-3">
      {imageId ? <img src={imageSrc(imageId)} alt="" className="h-16 w-16 flex-none rounded border border-line object-cover" /> : <div className="flex h-16 w-16 flex-none items-center justify-center rounded border border-dashed border-line text-[11px] text-muted">No image</div>}
      <div className="min-w-0 space-y-1">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(event) => void pick(event.target.files?.[0])} disabled={disabled || busy} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()} disabled={disabled || busy}>
            {busy ? "Uploading…" : imageId ? "Change image" : "Upload image"}
          </Button>
          {imageId ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)} disabled={disabled}>
              Remove
            </Button>
          ) : null}
        </div>
        <p className="text-[11px] text-muted">PNG, JPG, WebP or GIF, up to 3 MB.</p>
        {error ? <p className="text-xs font-semibold text-[#b42318]">{error}</p> : null}
      </div>
    </div>
  );
}

function SpaceItemFields({
  item,
  onChange,
  siteId,
  imageSrc,
  disabled,
  idPrefix,
  subhead,
  richText,
  eyebrow,
}: {
  item: SpaceItem;
  onChange: (item: SpaceItem) => void;
  siteId: string;
  imageSrc: (id: string) => string;
  disabled?: boolean;
  idPrefix: string;
  /** A field before the headline (the space ad's small label). */
  eyebrow?: React.ReactNode;
  /** Extra fields after the headline (the space ad's subheadline). */
  subhead?: React.ReactNode;
  /** Replaces the plain "Short text" box (the space ad's rich-text editor). */
  richText?: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      {eyebrow}
      <Field label="Headline" htmlFor={`${idPrefix}-h`}>
        <Input id={`${idPrefix}-h`} value={item.headline} onChange={(event) => onChange({ ...item, headline: event.target.value })} maxLength={200} disabled={disabled} placeholder="There are just 15 trading days left to move your money" />
      </Field>
      {subhead}
      <Field label="Image" htmlFor={`${idPrefix}-img`}>
        <ImagePicker siteId={siteId} imageId={item.imageId} imageSrc={imageSrc} onChange={(imageId) => onChange({ ...item, imageId })} disabled={disabled} />
      </Field>
      {richText ?? (
        <Field label="Short text" htmlFor={`${idPrefix}-t`} hint="Two to four sentences. Leave a blank line for a new paragraph. Use **bold**, *italic*, or [brackets] to link words to the Link below.">
          <Textarea id={`${idPrefix}-t`} value={item.text} onChange={(event) => onChange({ ...item, text: event.target.value })} maxLength={600} className="min-h-20" disabled={disabled} />
        </Field>
      )}
      <Field label="Link" htmlFor={`${idPrefix}-l`} hint="Where the headline, image, button and [bracketed] words go. Clicks count as ad clicks.">
        <Input id={`${idPrefix}-l`} type="url" value={item.link ?? ""} onChange={(event) => onChange({ ...item, link: event.target.value || null })} placeholder="https://" disabled={disabled} />
      </Field>
    </div>
  );
}

/** Small pill radio group (layout, link or button). */
function Choice<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="radiogroup" aria-label={label}>
      <span className="text-xs font-semibold text-muted">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          disabled={disabled}
          className={`inline-flex min-h-9 items-center rounded-md border px-3 font-semibold disabled:opacity-50 ${value === option.value ? "border-accent bg-accent/10 text-accent" : "border-line bg-white"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** An optional color: off = none (the page's own look). */
function OptionalColor({ label, value, fallback, onChange, disabled }: { label: string; value: string | null; fallback: string; onChange: (value: string | null) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="inline-flex items-center gap-2">
        <input type="checkbox" checked={value !== null} onChange={(event) => onChange(event.target.checked ? fallback : null)} disabled={disabled} />
        {label}
      </label>
      {value !== null ? <HexColorField size="sm" value={value} onChange={(hex) => onChange(hex)} disabled={disabled} label={`${label} color`} /> : null}
    </div>
  );
}

const SIZE_NAMES = ["Small", "Normal", "Large", "Extra large", "Huge"];
/** Names for BORDER_WIDTHS, in the same order. */
const BORDER_NAMES = ["Thin", "Normal", "Thick", "Thicker", "Thickest"];

/** A space ad's or stack's own style: headline alignment and sizes, link color, and the box behind it. Folded unless something is set. */
function BoxFields<T extends AdBox>({ ad, onChange, disabled, idPrefix, hasButton = false, alignable = true, linkLabel = "Link color" }: { ad: T; onChange: (ad: T) => void; disabled?: boolean; idPrefix: string; hasButton?: boolean; alignable?: boolean; linkLabel?: string }) {
  const sizeSelect = (id: string, label: string, value: number | null, sizes: readonly number[], fallback: number, set: (value: number | null) => void) => {
    const normalAt = sizes.indexOf(fallback);
    return (
      <label htmlFor={id} className="inline-flex items-center gap-2 text-sm">
        <span className="text-xs font-semibold text-muted">{label}</span>
        <select id={id} value={value === null || value === fallback ? "" : value} onChange={(event) => set(event.target.value ? Number(event.target.value) : null)} disabled={disabled} className="pc-control text-sm">
          {sizes.map((n, i) => (
            <option key={n} value={n === fallback ? "" : n} title={`${n}px`}>
              {SIZE_NAMES[i - normalAt + 1] ?? (i < normalAt ? "Small" : "Huge")}
            </option>
          ))}
          {value !== null && !sizes.includes(value) ? <option value={value}>Custom ({value}px)</option> : null}
        </select>
      </label>
    );
  };
  const styled = ad.align !== "left" || ad.headlineSize !== null || ad.textSize !== null || ad.linkColor !== null || ad.bg !== null || ad.border !== null;
  return (
    <details open={styled} className="rounded-md border border-line px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold">{alignable ? "Style (alignment, sizes, colors)" : "Style (sizes, colors)"}</summary>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {alignable ? (
            <Choice<AdAlign>
              label={hasButton ? "Align headline and button" : "Align headline"}
              value={ad.align}
              onChange={(align) => onChange({ ...ad, align })}
              disabled={disabled}
              options={[
                { value: "left", label: "Left" },
                { value: "center", label: "Center" },
                { value: "right", label: "Right" },
              ]}
            />
          ) : null}
          {sizeSelect(`${idPrefix}-hs`, "Headline size", ad.headlineSize, HEADLINE_SIZES, DEFAULT_HEADLINE_SIZE, (headlineSize) => onChange({ ...ad, headlineSize }))}
          {sizeSelect(`${idPrefix}-ts`, "Text size", ad.textSize, TEXT_SIZES, DEFAULT_TEXT_SIZE, (textSize) => onChange({ ...ad, textSize }))}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-xs font-semibold text-muted">Colors</span>
          <OptionalColor label={linkLabel} value={ad.linkColor} fallback="#1d4ed8" onChange={(linkColor) => onChange({ ...ad, linkColor })} disabled={disabled} />
          <OptionalColor label="Background" value={ad.bg} fallback="#f5f7fa" onChange={(bg) => onChange({ ...ad, bg })} disabled={disabled} />
          <OptionalColor label="Border" value={ad.border} fallback="#d0d5dd" onChange={(border) => onChange({ ...ad, border })} disabled={disabled} />
          {ad.border !== null ? (
            <label htmlFor={`${idPrefix}-bw`} className="inline-flex items-center gap-2 text-sm">
              <span className="text-xs font-semibold text-muted">Border thickness</span>
              <select id={`${idPrefix}-bw`} value={ad.borderWidth ?? DEFAULT_BORDER_WIDTH} onChange={(event) => onChange({ ...ad, borderWidth: Number(event.target.value) === DEFAULT_BORDER_WIDTH ? null : Number(event.target.value) })} disabled={disabled} className="pc-control text-sm">
                {BORDER_WIDTHS.map((n, i) => (
                  <option key={n} value={n}>
                    {BORDER_NAMES[i] ?? `${n}px`} ({n}px)
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>
    </details>
  );
}

/** The fields of a custom ad (text ad, space ad, ribbon space ad or space ad stack). Controlled. */
export function CustomAdFields({ ad, onChange, siteId, imageSrc, disabled, idPrefix }: { ad: CustomAd; onChange: (ad: CustomAd) => void; siteId: string; imageSrc: (id: string) => string; disabled?: boolean; idPrefix: string }) {
  const setType = (type: CustomAdType) => {
    if (type === ad.type) return;
    // Carry the headline/text/link over where it fits, so switching type does not lose the writing.
    const first: SpaceItem | null = ad.type === "space" ? { ...ad, text: spaceText(ad) } : ad.type === "stack" ? (ad.items[0] ?? null) : ad.type === "ribbon" ? ad : null;
    if (type === "text") onChange({ type: "text", text: ad.type === "text" ? ad.text : (first?.headline ?? ""), link: ad.type === "text" ? ad.link : (first?.link ?? null), sponsor: "", look: "box" });
    else if (type === "ribbon") {
      const empty = emptyCustomAd("ribbon") as Extract<CustomAd, { type: "ribbon" }>;
      const colors = ad.type === "text" ? {} : adStyle(ad);
      onChange(first ? { ...empty, headline: first.headline, text: adPlainText(first.text), imageId: first.imageId, link: first.link, ...colors } : { ...empty, headline: ad.type === "text" ? ad.text.slice(0, 200) : "", link: ad.type === "text" ? ad.link : null });
    } else if (type === "space") {
      const empty = emptyCustomAd("space") as Extract<CustomAd, { type: "space" }>;
      const colors = ad.type === "stack" || ad.type === "ribbon" ? adStyle(ad) : {};
      onChange(first ? { ...empty, headline: first.headline, imageId: first.imageId, text: first.text, link: first.link, ...colors } : { ...empty, headline: ad.type === "text" ? ad.text : "", link: ad.type === "text" ? ad.link : null });
    } else {
      const colors = ad.type === "space" || ad.type === "ribbon" ? adStyle(ad) : DEFAULT_AD_STYLE;
      const item: SpaceItem = first ? { headline: first.headline, imageId: first.imageId, text: first.text, link: first.link } : { headline: ad.type === "text" ? ad.text : "", imageId: null, text: "", link: ad.type === "text" ? ad.link : null };
      onChange({ type: "stack", header: "Further reading", items: [item], ...colors });
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Custom ad type">
        {CUSTOM_AD_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={ad.type === type}
            onClick={() => setType(type)}
            disabled={disabled}
            className={`inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-semibold ${ad.type === type ? "border-accent bg-accent/10 text-accent" : "border-line bg-white"}`}
          >
            {CUSTOM_AD_TYPE_LABEL[type]}
          </button>
        ))}
      </div>
      {ad.type === "text" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ad text" htmlFor={`${idPrefix}-text`} hint="Two short lines work best. Shown in the light-grey ad box.">
            <Textarea id={`${idPrefix}-text`} value={ad.text} onChange={(event) => onChange({ ...ad, text: event.target.value })} className="min-h-16" maxLength={400} disabled={disabled} />
          </Field>
          <Field label="Ad link (optional)" htmlFor={`${idPrefix}-link`} hint="Clicks count as ad clicks.">
            <Input id={`${idPrefix}-link`} type="url" value={ad.link ?? ""} onChange={(event) => onChange({ ...ad, link: event.target.value || null })} placeholder="https://" disabled={disabled} />
          </Field>
          <Field label="Sponsored by (optional)" htmlFor={`${idPrefix}-sponsor`} hint="Shown after the text as “[Sponsored by …]”.">
            <Input id={`${idPrefix}-sponsor`} value={ad.sponsor ?? ""} onChange={(event) => onChange({ ...ad, sponsor: event.target.value })} maxLength={80} disabled={disabled} placeholder="Daily Health Digital" />
          </Field>
          <Choice<TextAdLook>
            label="Look"
            value={ad.look ?? "box"}
            onChange={(look) => onChange({ ...ad, look })}
            disabled={disabled}
            options={[
              { value: "box", label: "Grey box" },
              { value: "plain", label: "Plain bold link (no box)" },
            ]}
          />
        </div>
      ) : null}
      {ad.type === "ribbon" ? (
        <>
          <Field label="Headline" htmlFor={`${idPrefix}-rh`}>
            <Input id={`${idPrefix}-rh`} value={ad.headline} onChange={(event) => onChange({ ...ad, headline: event.target.value })} maxLength={200} disabled={disabled} placeholder="Luna sounds alarm on farm bill" />
          </Field>
          <Field label="Text (optional)" htmlFor={`${idPrefix}-rt`} hint="One or two short lines under the headline.">
            <Textarea id={`${idPrefix}-rt`} value={ad.text} onChange={(event) => onChange({ ...ad, text: event.target.value })} className="min-h-16" maxLength={400} disabled={disabled} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Source name (optional)" htmlFor={`${idPrefix}-rs`} hint="The small line at the bottom, like a publication's name.">
              <Input id={`${idPrefix}-rs`} value={ad.source} onChange={(event) => onChange({ ...ad, source: event.target.value })} maxLength={80} disabled={disabled} placeholder="Washington Examiner" />
            </Field>
            <Field label="Link" htmlFor={`${idPrefix}-rl`} hint="The whole card links here. Clicks count as ad clicks.">
              <Input id={`${idPrefix}-rl`} type="url" value={ad.link ?? ""} onChange={(event) => onChange({ ...ad, link: event.target.value || null })} placeholder="https://" disabled={disabled} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-sm font-semibold">Image (right side)</p>
              <p className="text-xs text-muted">Shown as a square with rounded corners.</p>
              <ImagePicker siteId={siteId} imageId={ad.imageId} imageSrc={imageSrc} onChange={(imageId) => onChange({ ...ad, imageId })} disabled={disabled} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">Source icon (optional)</p>
              <p className="text-xs text-muted">A small logo shown before the source name.</p>
              <ImagePicker siteId={siteId} imageId={ad.sourceIconId} imageSrc={imageSrc} onChange={(sourceIconId) => onChange({ ...ad, sourceIconId })} disabled={disabled} />
            </div>
          </div>
          <BoxFields ad={ad} onChange={onChange} disabled={disabled} idPrefix={idPrefix} alignable={false} linkLabel="Headline color" />
        </>
      ) : null}
      {ad.type === "space" ? (
        <>
          <Choice<SpaceLayout>
            label="Layout"
            value={ad.layout}
            onChange={(layout) => onChange({ ...ad, layout })}
            disabled={disabled}
            options={[
              { value: "top", label: "Headline, image, then text" },
              { value: "side", label: "Image right, text beside" },
              { value: "left", label: "Image left, text wraps" },
            ]}
          />
          <SpaceItemFields
            item={ad}
            onChange={(item) => onChange({ ...ad, ...item })}
            siteId={siteId}
            imageSrc={imageSrc}
            disabled={disabled}
            idPrefix={idPrefix}
            richText={
              <Field label="Text" htmlFor={`${idPrefix}-rt`} hint="Bold, italic, colors, alignment, lists and links. Clicks on its links count as ad clicks.">
                <RichTextEditor
                  key={`${idPrefix}-rt`}
                  id={`${idPrefix}-rt`}
                  defaultValue={ad.html || adTextToHtml(ad.text, ad.link)}
                  onChange={(html) => onChange({ ...ad, html, text: "" })}
                  features={{ images: false, embeds: false, headings: false, quotes: false, dividers: false, source: false }}
                  minHeight={120}
                  placeholder="Two to four sentences."
                  disabled={disabled}
                />
                {ad.html.length > MAX_AD_HTML ? <p className="mt-1 text-xs font-semibold text-[#b42318]">This text is too long ({ad.html.length.toLocaleString()} of {MAX_AD_HTML.toLocaleString()} characters with its formatting). Shorten it, or the end is cut off when you save.</p> : null}
              </Field>
            }
            eyebrow={
              <div className="space-y-1">
                <Field label="Small label above the headline (optional)" htmlFor={`${idPrefix}-eb`} hint="A small grey label in capitals, like SPONSORED.">
                  <Input id={`${idPrefix}-eb`} value={ad.eyebrow} onChange={(event) => onChange({ ...ad, eyebrow: event.target.value })} maxLength={40} disabled={disabled} placeholder="Sponsored" />
                </Field>
                {!ad.eyebrow ? (
                  <button type="button" className="text-xs font-semibold text-accent" onClick={() => onChange({ ...ad, eyebrow: "Sponsored" })} disabled={disabled}>
                    + Add “Sponsored”
                  </button>
                ) : null}
              </div>
            }
            subhead={
              <Field label="Subheadline (optional)" htmlFor={`${idPrefix}-sub`} hint="A short italic line under the headline.">
                <Input id={`${idPrefix}-sub`} value={ad.subhead} onChange={(event) => onChange({ ...ad, subhead: event.target.value })} maxLength={200} disabled={disabled} placeholder="(It's so easy)" />
              </Field>
            }
          />
          <Choice<"link" | "button">
            label="Under the text"
            value={ad.button === null ? "link" : "button"}
            onChange={(value) => onChange({ ...ad, button: value === "link" ? null : ad.button || "Learn more" })}
            disabled={disabled}
            options={[
              { value: "link", label: "“Details here” link" },
              { value: "button", label: "Button" },
            ]}
          />
          {ad.button !== null ? (
            <Field label="Button text" htmlFor={`${idPrefix}-btn`}>
              <Input id={`${idPrefix}-btn`} value={ad.button} onChange={(event) => onChange({ ...ad, button: event.target.value })} maxLength={60} disabled={disabled} placeholder="Watch the briefing" />
            </Field>
          ) : null}
          {ad.button !== null ? (
            <Choice<ButtonWidth>
              label="Button width"
              value={ad.buttonWidth}
              onChange={(buttonWidth) => onChange({ ...ad, buttonWidth })}
              disabled={disabled}
              options={[
                { value: "auto", label: "Normal" },
                { value: "wide", label: "Wide" },
                { value: "full", label: "Full width" },
              ]}
            />
          ) : null}
          {ad.button !== null ? (
            <Choice<"normal" | "large">
              label="Button size"
              value={ad.buttonSize}
              onChange={(buttonSize) => onChange({ ...ad, buttonSize })}
              disabled={disabled}
              options={[
                { value: "normal", label: "Normal" },
                { value: "large", label: "Large" },
              ]}
            />
          ) : null}
          {ad.button !== null ? (
            <OptionalColor label="Button color" value={ad.buttonColor} fallback="#2f6f55" onChange={(buttonColor) => onChange({ ...ad, buttonColor })} disabled={disabled} />
          ) : null}
          <BoxFields ad={ad} onChange={onChange} disabled={disabled} idPrefix={idPrefix} hasButton={ad.button !== null} />
        </>
      ) : null}
      {ad.type === "stack" ? (
        <>
          <Field label="Header" htmlFor={`${idPrefix}-header`} hint="Shown above the ads, e.g. “Further reading” or “Recommended links”.">
            <Input id={`${idPrefix}-header`} value={ad.header} onChange={(event) => onChange({ ...ad, header: event.target.value })} maxLength={80} disabled={disabled} />
          </Field>
          {ad.items.map((item, index) => (
            <div key={index} className="rounded-lg border border-line p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold">Ad {index + 1}</p>
                {ad.items.length > 1 ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...ad, items: ad.items.filter((_, i) => i !== index) })} disabled={disabled}>
                    Remove
                  </Button>
                ) : null}
              </div>
              <SpaceItemFields item={item} onChange={(next) => onChange({ ...ad, items: ad.items.map((old, i) => (i === index ? next : old)) })} siteId={siteId} imageSrc={imageSrc} disabled={disabled} idPrefix={`${idPrefix}-${index}`} />
            </div>
          ))}
          {ad.items.length < MAX_STACK_ITEMS ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ ...ad, items: [...ad.items, { headline: "", imageId: null, text: "", link: null }] })} disabled={disabled}>
              + Add another ad to the stack
            </Button>
          ) : (
            <p className="text-xs text-muted">A stack holds up to {MAX_STACK_ITEMS} ads.</p>
          )}
          <BoxFields ad={ad} onChange={onChange} disabled={disabled} idPrefix={idPrefix} />
        </>
      ) : null}
    </div>
  );
}

/** The live preview of what a slot holds (links go nowhere; ad zones load on click). */
export function SlotPreview({ state, library, codes, imageSrc }: { state: SlotState; library: readonly LibraryAd[]; codes: readonly AdZoneSummary[]; imageSrc: (id: string) => string }) {
  const links: AdLinks = { href: () => "#", imageSrc };
  const parsed = parseAdChoice(state.choice);
  if (parsed.kind === "custom") return hasContent(state.custom) ? <CustomAdView ad={state.custom} links={links} /> : null;
  if (parsed.kind === "lib") {
    const item = library.find((ad) => ad.id === parsed.id);
    return item ? <CustomAdView ad={item.ad} links={links} /> : null;
  }
  if (parsed.kind === "code") {
    const code = codes.find((item) => item.id === parsed.id);
    return code ? <AdPreviewFrame code={code.code} title={`Ad zone ${code.name}`} /> : null;
  }
  return null;
}

/**
 * One ad slot of a post: No ad, a custom ad written here (text ad, space ad,
 * ribbon space ad or space ad stack, optionally saved to the ad library), an ad
 * from the library, or an ad zone. Submits `<field>` (the choice), `<field>Text`/
 * `<field>Link` (text ad), `<field>Custom` (the ad's JSON; for a text ad only its
 * sponsor line and look), and `<field>SaveLib` /
 * `<field>LibName`.
 */
export function AdSlotFields({
  slot,
  field,
  label,
  hint,
  initial,
  codes,
  library,
  siteId,
  imageSrc,
  adsTabHref,
  onChange,
  disabled,
  position,
  onPosition,
  swaps,
}: {
  slot: AdSlot;
  field: string;
  label: string;
  hint: string;
  initial: SlotState;
  codes: readonly AdZoneSummary[];
  library: readonly LibraryAd[];
  siteId: string;
  imageSrc: (id: string) => string;
  adsTabHref: string;
  onChange: (state: SlotState) => void;
  disabled?: boolean;
  position?: BottomPosition;
  onPosition?: (position: BottomPosition) => void;
  /** "Swap with" buttons: trade this slot's whole ad with another slot's. */
  swaps?: readonly { label: string; onSwap: () => void }[];
}) {
  const start = parseAdChoice(initial.choice);
  const removed = (start.kind === "code" && !codes.some((code) => code.id === start.id)) || (start.kind === "lib" && !library.some((ad) => ad.id === start.id));
  const [mode, setMode] = useState<Mode>(removed ? "none" : start.kind);
  const [custom, setCustom] = useState<CustomAd>(initial.custom);
  const [libId, setLibId] = useState(start.kind === "lib" && !removed ? start.id : (library[0]?.id ?? ""));
  const [zone, setZone] = useState(start.kind === "code" && !removed ? start.id : (codes[0]?.id ?? ""));
  const [libName, setLibName] = useState("");
  const [missing, setMissing] = useState(removed);

  const choice = mode === "custom" ? custom.type : mode === "lib" ? (libId ? `lib:${libId}` : "none") : mode === "code" ? (zone ? `code:${zone}` : "none") : "none";
  useEffect(() => onChange({ choice, custom }), [choice, custom, onChange]);

  const modes: { value: Mode; label: string; detail: string }[] = [
    { value: "none", label: "No ad", detail: "Nothing shows here." },
    { value: "custom", label: "Custom ad", detail: "Written on this post." },
    { value: "lib", label: "From ad library", detail: "An ad saved for reuse." },
    { value: "code", label: "Ad zone", detail: "Kevel, Taboola, AdSense…" },
  ];
  const pick = (value: Mode) => {
    setMode(value);
    setMissing(false);
  };
  const libraryAd = library.find((ad) => ad.id === libId);

  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{hint}</p>
        {swaps?.length ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-muted">Swap with</span>
            {swaps.map((swap) => (
              <button key={swap.label} type="button" onClick={swap.onSwap} disabled={disabled} className="inline-flex min-h-8 items-center rounded-md border border-line bg-white px-2 font-semibold hover:bg-canvas disabled:opacity-50">
                {swap.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <input type="hidden" name={field} value={choice} />
      <input type="hidden" name={`${field}Text`} value={custom.type === "text" ? custom.text : ""} />
      <input type="hidden" name={`${field}Link`} value={custom.type === "text" ? (custom.link ?? "") : ""} />
      <input type="hidden" name={`${field}Custom`} value={custom.type === "text" ? JSON.stringify({ type: "text", sponsor: custom.sponsor ?? "", look: custom.look ?? "box" }) : JSON.stringify(custom)} />
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="radiogroup" aria-label={label}>
        {modes.map((option) => (
          <label key={option.value} className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${mode === option.value ? "border-accent bg-accent/5" : "border-line bg-white"}`}>
            <input type="radio" name={`${field}Mode`} value={option.value} checked={mode === option.value} onChange={() => pick(option.value)} disabled={disabled} className="mt-1" />
            <span>
              <span className="block font-semibold">{option.label}</span>
              <span className="hidden text-xs text-muted sm:block">{option.detail}</span>
            </span>
          </label>
        ))}
      </div>

      {slot === "bottom" && mode !== "none" && position && onPosition ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs font-semibold text-muted">Position</span>
          {(["before", "after"] as const).map((value) => (
            <label key={value} className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 ${position === value ? "border-accent bg-accent/5" : "border-line bg-white"}`}>
              <input type="radio" name="bottomAdPosition" value={value} checked={position === value} onChange={() => onPosition(value)} disabled={disabled} />
              {value === "before" ? "Above “Action to take”" : "Below “Action to take”"}
            </label>
          ))}
        </div>
      ) : null}

      {mode === "custom" ? (
        <div className="space-y-3">
          <CustomAdFields ad={custom} onChange={setCustom} siteId={siteId} imageSrc={imageSrc} disabled={disabled} idPrefix={field} />
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-canvas px-3 py-2 text-sm">
            <label htmlFor={`${field}LibName`}>Save to ad library as</label>
            {libName.trim() ? <input type="hidden" name={`${field}SaveLib`} value="1" /> : null}
            <Input id={`${field}LibName`} name={`${field}LibName`} value={libName} onChange={(event) => setLibName(event.target.value)} maxLength={80} placeholder="Name (leave empty to skip)" className="min-w-0 flex-1" disabled={disabled} />
          </div>
        </div>
      ) : null}

      {mode === "lib" ? (
        library.length ? (
          <Field label="Ad from the library" htmlFor={`${field}Lib`} hint={libraryAd ? customAdSummary(libraryAd.ad) : undefined}>
            <select
              id={`${field}Lib`}
              value={libId}
              onChange={(event) => {
                setLibId(event.target.value);
                setMissing(false);
              }}
              disabled={disabled}
              className="pc-control w-full text-sm"
            >
              {library.map((ad) => (
                <option key={ad.id} value={ad.id}>
                  {ad.name} · {CUSTOM_AD_TYPE_LABEL[ad.ad.type]}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-xs text-muted">
            The ad library is empty. Write a custom ad and name it under “Save to ad library as”, or add one on the <a href={adsTabHref} className="font-semibold text-accent underline">Ads tab</a>.
          </p>
        )
      ) : null}

      {mode === "code" ? (
        codes.length ? (
          <Field label="Ad zone" htmlFor={`${field}Zone`} hint="Clicks inside the zone are counted in this post's stats.">
            <select
              id={`${field}Zone`}
              value={zone}
              onChange={(event) => {
                setZone(event.target.value);
                setMissing(false);
              }}
              disabled={disabled}
              className="pc-control w-full text-sm"
            >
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
      {missing ? <p className="text-xs font-semibold text-[#b54708]">The ad this slot used was removed. Pick another one and save.</p> : null}
    </fieldset>
  );
}

/** Ads tab → add or edit a library ad: a name and the ad itself, posted as JSON to saveLibraryAd. */
export function LibraryAdForm({
  action,
  siteId,
  siteSlug,
  item,
  cancelHref,
  look,
}: {
  action: (formData: FormData) => void | Promise<void>;
  siteId: string;
  siteSlug: string;
  item: LibraryAd | null;
  cancelHref: string;
  look: Look;
}) {
  const [ad, setAd] = useState<CustomAd>(item?.ad ?? emptyCustomAd("space"));
  const imageSrc = (id: string) => `${miniBlogPath(siteSlug, "asset")}/${id}`;
  return (
    <form action={action} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <div className="min-w-0 space-y-4">
        <input type="hidden" name="siteId" value={siteId} />
        {item ? <input type="hidden" name="id" value={item.id} /> : null}
        <input type="hidden" name="ad" value={JSON.stringify(ad)} />
        <Field label="Name" htmlFor="lib-name" hint="Writers pick it by this name on a post. Readers never see it.">
          <Input id="lib-name" name="name" defaultValue={item?.name ?? ""} maxLength={80} required placeholder="Navellier 15 days" />
        </Field>
        <CustomAdFields ad={ad} onChange={setAd} siteId={siteId} imageSrc={imageSrc} idPrefix="lib" />
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{item ? "Save ad" : "Add to library"}</Button>
          <a href={cancelHref} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
            Cancel
          </a>
        </div>
        {item ? <p className="text-xs text-muted">Saving changes this ad on every post that uses it.</p> : null}
      </div>
      <div className="min-w-0">
        <SitePreview label="Preview">
          <LookRoot look={look}>
            <div className="mb-wrap">{hasContent(ad) ? <CustomAdView ad={ad} links={{ href: () => "#", imageSrc }} /> : <p className="text-xs text-muted">Fill in the ad to see it.</p>}</div>
          </LookRoot>
        </SitePreview>
      </div>
    </form>
  );
}
