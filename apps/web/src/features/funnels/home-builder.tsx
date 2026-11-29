"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BLOCK_ALIGNS,
  RADIAL_POSITIONS,
  PHOTO_SHAPES,
  BLOCK_INFO,
  BLOCK_PADDINGS,
  BLOCK_TYPES,
  BLOCK_WIDTHS,
  MAX_BLOCKS,
  MAX_ITEMS,
  MAX_TIERS,
  blockSummary,
  duplicateBlock,
  moveBlockBy,
  moveBlockTo,
  newBlock,
  removeBlock,
  updateBlock,
  type Block,
  type BlockStyle,
  type BlockType,
} from "../../../../../modules/funnels/blocks";
import { utcToZonedLocal, zonedLocalToUtc } from "../../../../../modules/funnels/time";
import { LivePreview, useDraftSaver } from "./live-preview";
import { RichTextArea } from "./rich-text-area";
import { discardDrafts, saveHomeDraft, saveHomePage, saveOfferDraft, saveOfferSection, uploadFunnelImage } from "./site-actions";

type Option = { value: string; label: string };
export type HomeBuilderProps = {
  /** home = the microsite home page; offer = the offer section under module pages (#offer). */
  target?: "home" | "offer";
  funnelId: string;
  publicPath: string;
  timeZone: string;
  zone: string;
  initial: { blocks: Block[]; shell: boolean; title: string };
  forms: Option[];
  /** The funnel's SMS opt-in forms. */
  smsForms?: Option[];
  modules: Option[];
  pages: Option[];
  hostCount: number;
  canWrite: boolean;
  hasDraft: boolean;
};

const input = "block h-11 w-full min-w-0 rounded-md border border-line bg-white px-3 text-sm text-ink";
const small = "inline-flex min-h-9 items-center justify-center rounded-md border border-line bg-white px-2.5 text-xs font-semibold hover:bg-canvas disabled:opacity-40";

/** A link to another builder tab. Opens in a new browser tab, so nothing unsaved here is lost. */
function TabLink({ funnelId, tab, children }: { funnelId: string; tab: string; children: ReactNode }) {
  return (
    <a href={`/funnels/${funnelId}?tab=${tab}`} target="_blank" rel="noopener" className="font-semibold text-accent underline underline-offset-2" title="Opens in a new tab, so nothing unsaved here is lost">
      {children} ↗
    </a>
  );
}

function Labelled({ label, htmlFor, hint, children, className = "" }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function TextInput({ id, label, value, onChange, hint, type = "text", placeholder, className }: { id: string; label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; type?: string; placeholder?: string; className?: string }) {
  return (
    <Labelled label={label} htmlFor={id} hint={hint} className={className}>
      <input id={id} type={type} className={input} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </Labelled>
  );
}

function SelectInput({ id, label, value, options, onChange, hint, className }: { id: string; label: string; value: string; options: Option[]; onChange: (value: string) => void; hint?: ReactNode; className?: string }) {
  return (
    <Labelled label={label} htmlFor={id} hint={hint} className={className}>
      <select id={id} className="pc-control w-full text-sm" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-accent" />
      <span>
        <span className="font-semibold">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

function ColorOrNone({ id, label, value, onChange, noneLabel }: { id: string; label: string; value: string | null; onChange: (value: string | null) => void; noneLabel: string }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input id={id} type="color" value={value ?? "#ffffff"} onChange={(event) => onChange(event.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-line bg-white p-1" style={value ? undefined : { opacity: 0.4 }} />
        {value ? (
          <button type="button" className={small} onClick={() => onChange(null)}>
            {noneLabel}
          </button>
        ) : (
          <span className="text-xs text-muted">{noneLabel}</span>
        )}
      </div>
    </div>
  );
}

const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function StyleFields({ block, set, props }: { block: Block; set: (style: Partial<BlockStyle>) => void; props: HomeBuilderProps }) {
  const id = (name: string) => `${block.id}-style-${name}`;
  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted">Style</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <ColorOrNone id={id("bg")} label="Background" value={block.style.bg} onChange={(bg) => set({ bg })} noneLabel="Page colour" />
        <ColorOrNone id={id("text")} label="Text" value={block.style.text} onChange={(text) => set({ text })} noneLabel="Page text" />
        <SelectInput id={id("padding")} label="Padding" value={block.style.padding} options={BLOCK_PADDINGS.map((value) => ({ value, label: cap(value) }))} onChange={(padding) => set({ padding: padding as BlockStyle["padding"] })} />
        <SelectInput id={id("width")} label="Width" value={block.style.width} options={BLOCK_WIDTHS.map((value) => ({ value, label: cap(value) }))} onChange={(width) => set({ width: width as BlockStyle["width"] })} />
        <SelectInput id={id("align")} label="Align" value={block.style.align} options={BLOCK_ALIGNS.map((value) => ({ value, label: cap(value) }))} onChange={(align) => set({ align: align as BlockStyle["align"] })} />
      </div>
      <details className="mt-3" open={Boolean(block.style.bg2 || block.style.imageAssetId || block.style.imageSrc)}>
        <summary className="cursor-pointer text-sm font-semibold">Gradient and background image</summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <ColorOrNone id={id("bg2")} label={block.style.gradient === "radial" ? "Glow colour" : "Gradient to"} value={block.style.bg2} onChange={(bg2) => set({ bg2 })} noneLabel="No gradient" />
            <SelectInput id={id("gradient")} label="Gradient" value={block.style.gradient} options={[{ value: "linear", label: "Linear (Background → Gradient to)" }, { value: "radial", label: "Radial glow (glow in the middle, Background around it)" }]} onChange={(gradient) => set({ gradient: gradient as BlockStyle["gradient"] })} />
            {block.style.gradient === "radial" ? (
              <SelectInput id={id("radialAt")} label="Glow position" value={block.style.radialAt} options={RADIAL_POSITIONS.map((value) => ({ value, label: cap(value) }))} onChange={(radialAt) => set({ radialAt: radialAt as BlockStyle["radialAt"] })} />
            ) : (
              <TextInput id={id("angle")} label="Angle (°)" type="number" hint="135 = top-left to bottom-right." value={String(block.style.angle)} onChange={(value) => set({ angle: Math.max(0, Math.min(360, Number(value) || 0)) })} />
            )}
            <TextInput id={id("dim")} label="Colour over image (%)" type="number" hint="Only with an image." value={String(block.style.imageDim)} onChange={(value) => set({ imageDim: Math.max(0, Math.min(100, Number(value) || 0)) })} />
          </div>
          <p className="text-xs text-muted">Linear: Background → Gradient to. Radial glow: the glow colour sits in the middle (or top / bottom) and fades out to the Background colour. Gradients need a Background colour too.</p>
          <Toggle label="Share this background with the next block" checked={block.style.groupWithNext} onChange={(groupWithNext) => set({ groupWithNext })} hint="Joined blocks are painted as one band with the first block's background, so a glow or gradient runs across them without seams. Turn it on for every block of the group except the last." />
          <UploadField id={id("img")} label="Background image" assetId={block.style.imageAssetId} src={block.style.imageSrc} onChange={(value) => set({ imageAssetId: value.assetId, imageSrc: value.src })} funnelId={props.funnelId} publicPath={props.publicPath} />
        </div>
      </details>
    </fieldset>
  );
}

function targetOptions(props: HomeBuilderProps): Option[] {
  return [{ value: "", label: "A web address…" }, { value: "#offer", label: "The offer section on this page" }, ...props.modules.map((item) => ({ value: `module:${item.value}`, label: `Module: ${item.label}` })), ...props.pages.map((item) => ({ value: `page:${item.value}`, label: `Page: ${item.label}` }))];
}

function TargetField({ id, label, value, onChange, props }: { id: string; label: string; value: string; onChange: (value: string) => void; props: HomeBuilderProps }) {
  const options = targetOptions(props);
  const internal = options.some((option) => option.value && option.value === value);
  const [custom, setCustom] = useState(!internal);
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <SelectInput
        id={`${id}-kind`}
        label={label}
        value={custom ? "" : value}
        options={options}
        onChange={(next) => {
          setCustom(next === "");
          onChange(next === "" ? "" : next);
        }}
      />
      {custom ? <TextInput id={id} label="Web address" type="url" value={value} placeholder="https://" onChange={onChange} /> : null}
    </div>
  );
}

/** Upload an image (or paste an https link) for any image slot: image blocks, logos, package images, testimonial photos. */
function UploadField({ id, label = "Image", assetId, src, onChange, funnelId, publicPath, hint }: { id: string; label?: string; assetId: string; src: string; onChange: (value: { assetId: string; src: string }) => void; funnelId: string; publicPath: string; hint?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The offer builder previews on a module page (/l/<funnel>/day-1); images live at /l/<funnel>/asset/<id>.
  const preview = assetId ? `${publicPath.replace(/\/day-\d+$/, "")}/asset/${assetId}` : src;
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
      <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md border border-line bg-canvas sm:w-[120px]">{preview ? <img src={preview} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">No image</span>}</div>
      <div className="min-w-0 space-y-2">
        <label className="text-sm font-medium" htmlFor={`${id}-file`}>
          {label}: upload
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          disabled={busy}
          className="block w-full text-sm"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setBusy(true);
            setError(null);
            const body = new FormData();
            body.set("funnelId", funnelId);
            body.set("kind", "block");
            body.set("file", file);
            const result = await uploadFunnelImage(body);
            setBusy(false);
            if (result.ok) onChange({ assetId: result.id, src: "" });
            else setError(result.error);
          }}
        />
        {busy ? <p className="text-xs text-muted">Uploading…</p> : null}
        {error ? <p className="text-xs text-[#912018]">{error}</p> : null}
        <TextInput id={`${id}-src`} label="…or image link (https)" hint={hint} value={src} onChange={(next) => onChange({ src: next, assetId: "" })} placeholder="https://" />
        {preview ? (
          <button type="button" className="text-xs font-semibold text-muted underline" onClick={() => onChange({ assetId: "", src: "" })}>
            Remove image
          </button>
        ) : null}
      </div>
    </div>
  );
}

const SIZE_OPTIONS = [
  { value: "", label: "The design's size" },
  { value: "md", label: "Medium" },
  { value: "lg", label: "Large" },
  { value: "xl", label: "Extra large" },
];

const TONE_OPTIONS = [
  { value: "accent", label: "Accent colour" },
  { value: "accent2", label: "Second accent" },
  { value: "highlight", label: "Highlight colour" },
];

function BlockFields({ block, set, props }: { block: Block; set: (patch: Record<string, unknown>) => void; props: HomeBuilderProps }) {
  const id = (name: string) => `${block.id}-${name}`;
  const local = (iso: string) => (iso ? utcToZonedLocal(new Date(iso), props.timeZone) : "");
  const fromLocal = (value: string) => zonedLocalToUtc(value, props.timeZone)?.toISOString() ?? "";
  switch (block.type) {
    case "headline":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("eyebrow")} label="Eyebrow" hint="Small line above the headline." value={block.eyebrow} onChange={(eyebrow) => set({ eyebrow })} />
          <span className="hidden sm:block" />
          <TextInput id={id("heading")} label="Headline" value={block.heading} onChange={(heading) => set({ heading })} />
          <TextInput id={id("accent")} label="Accent part" hint="Shown after the headline in a design colour." value={block.accent} onChange={(accent) => set({ accent })} />
          <SelectInput id={id("tone")} label="Accent part colour" value={block.accentTone} options={TONE_OPTIONS} onChange={(accentTone) => set({ accentTone })} hint={<>Set the colours on the <TabLink funnelId={props.funnelId} tab="design">Design tab</TabLink>.</>} />
          <Labelled label="Subhead" htmlFor={id("sub")} className="sm:col-span-2">
            <textarea id={id("sub")} rows={2} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={block.sub} onChange={(event) => set({ sub: event.target.value })} />
          </Labelled>
        </div>
      );
    case "text":
      return <RichTextArea funnelId={props.funnelId} id={id("html")} value={block.html} onChange={(html) => set({ html })} rows={8} />;
    case "event":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("eyebrow")} label="Eyebrow" value={block.eyebrow} onChange={(eyebrow) => set({ eyebrow })} />
          <TextInput id={id("title")} label="Title" hint="Empty = the funnel name." value={block.title} onChange={(title) => set({ title })} />
          <TextInput id={id("at")} label={`Date and time (${props.zone})`} type="datetime-local" hint="Empty = the funnel start." value={local(block.at)} onChange={(value) => set({ at: fromLocal(value) })} />
          <TextInput id={id("minutes")} label="Length (minutes)" type="number" value={String(block.minutes)} onChange={(value) => set({ minutes: Number(value) || 60 })} />
          <TextInput id={id("when")} label="Date line" hint="Optional text instead of the formatted date." value={block.when} onChange={(when) => set({ when })} className="sm:col-span-2" />
          <Toggle label="Show a countdown" checked={block.countdown} onChange={(countdown) => set({ countdown })} />
          <Toggle label="Add to calendar buttons" hint="Google Calendar and an .ics file, in the organization's time zone." checked={block.calendar} onChange={(calendar) => set({ calendar })} />
        </div>
      );
    case "countdown":
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <SelectInput
            id={id("target")}
            label="Counts down to"
            value={block.target}
            options={[
              { value: "start", label: "The funnel start" },
              { value: "end", label: "The funnel close" },
              { value: "episode", label: "The episode on screen expires" },
              { value: "custom", label: "A set time" },
            ]}
            onChange={(target) => set({ target })}
          />
          {block.target === "custom" ? <TextInput id={id("at")} label={`Time (${props.zone})`} type="datetime-local" value={local(block.at)} onChange={(value) => set({ at: fromLocal(value) })} /> : null}
        </div>
      );
    case "agenda":
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <SelectInput
            id={id("layout")}
            label="Layout"
            value={block.layout}
            options={[
              { value: "cards", label: "Thumbnail cards" },
              { value: "list", label: "List" },
            ]}
            onChange={(layout) => set({ layout })}
          />
          <div className="pt-6">
            <Toggle label="Link open modules" checked={block.linkModules} onChange={(linkModules) => set({ linkModules })} />
          </div>
          <p className="text-xs text-muted sm:col-span-3">Built from the modules (<TabLink funnelId={props.funnelId} tab="days">Modules tab</TabLink>) and placeholders marked “list in the agenda” (<TabLink funnelId={props.funnelId} tab="pages">Pages & links</TabLink>).</p>
        </div>
      );
    case "optin":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <SelectInput
            id={id("mode")}
            label="Collect with"
            value={block.mode}
            options={[
              { value: "email", label: "Simple email capture" },
              { value: "form", label: "A published form" },
              { value: "sms", label: "An SMS opt-in form" },
            ]}
            onChange={(mode) => set({ mode })}
          />
          {block.mode === "sms" ? (
            <SelectInput id={id("sms")} label="SMS form" hint={props.smsForms?.length ? "Phone + consent, built on the SMS forms tab." : "Add an SMS form on the SMS forms tab first."} value={block.smsFormId} options={[{ value: "", label: "Pick an SMS form" }, ...(props.smsForms ?? [])]} onChange={(smsFormId) => set({ smsFormId })} />
          ) : block.mode === "form" ? (
            <SelectInput id={id("form")} label="Form" hint={props.forms.length ? "Responses are stored in Forms." : "No published forms for this brand yet."} value={block.formSlug} options={[{ value: "", label: "Pick a form" }, ...props.forms]} onChange={(formSlug) => set({ formSlug })} />
          ) : (
            <TextInput id={id("button")} label="Button text" value={block.buttonText} onChange={(buttonText) => set({ buttonText })} />
          )}
          <Labelled label="Intro" htmlFor={id("intro")} className="sm:col-span-2">
            <textarea id={id("intro")} rows={2} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={block.intro} onChange={(event) => set({ intro: event.target.value })} />
          </Labelled>
        </div>
      );
    case "hosts":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <SelectInput
            id={id("layout")}
            label="Layout"
            value={block.layout}
            options={[
              { value: "grid", label: "Grid" },
              { value: "stacked", label: "Stacked" },
            ]}
            onChange={(layout) => set({ layout })}
          />
          <SelectInput id={id("cols")} label="Columns (wide screens)" value={String(block.columns)} options={[{ value: "0", label: "Automatic" }, ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))]} onChange={(value) => set({ columns: Number(value) })} />
          <SelectInput id={id("shape")} label="Photo shape" value={block.photoShape} options={PHOTO_SHAPES.map((value) => ({ value, label: cap(value) }))} onChange={(photoShape) => set({ photoShape })} />
          <ColorOrNone id={id("cardBg")} label="Card colour" value={block.cardBg} onChange={(cardBg) => set({ cardBg })} noneLabel="Content box" />
          <TextInput id={id("initial")} label="Show first (then Load more)" type="number" hint="0 = show everyone." value={String(block.initialCount)} onChange={(value) => set({ initialCount: Math.max(0, Math.min(60, Number(value) || 0)) })} />
          <p className="text-xs text-muted sm:col-span-2">{props.hostCount ? <>Shows the {props.hostCount} host{props.hostCount === 1 ? "" : "s"} from the <TabLink funnelId={props.funnelId} tab="hosts">Hosts tab</TabLink>. Add, edit or reorder them there.</> : <>Add hosts on the <TabLink funnelId={props.funnelId} tab="hosts">Hosts tab</TabLink>; this block stays hidden until then.</>}</p>
        </div>
      );
    case "button":
      return (
        <div className="space-y-3">
          <TextInput id={id("label")} label="Button text" value={block.label} onChange={(label) => set({ label })} />
          <TargetField id={id("target")} label="Goes to" value={block.target} onChange={(target) => set({ target })} props={props} />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectInput id={id("tone")} label="Button colour" value={block.tone} options={TONE_OPTIONS} onChange={(tone) => set({ tone })} />
            <SelectInput id={id("size")} label="Size" value={block.size} options={SIZE_OPTIONS} onChange={(size) => set({ size })} />
            <TextInput id={id("radius")} label="Corner radius (px)" type="number" hint="-1 = the design's." value={String(block.radius)} onChange={(value) => set({ radius: Math.max(-1, Math.min(40, Number(value))) })} />
          </div>
          <Toggle label="Open in a new tab" checked={block.newTab} onChange={(newTab) => set({ newTab })} />
          <Toggle label="CAPITAL LETTERS" checked={block.uppercase} onChange={(uppercase) => set({ uppercase })} />
          <Toggle label="Full width" checked={block.fullWidth} onChange={(fullWidth) => set({ fullWidth })} />
          <Toggle label="Pass the visitor's tracking values (utm_…) on to the web address" checked={block.passParams} onChange={(passParams) => set({ passParams })} hint="For checkout links: your order system sees which email or ad the buyer came from." />
        </div>
      );
    case "image":
      return (
        <div className="space-y-3">
          <UploadField id={id("img")} assetId={block.assetId} src={block.src} onChange={set} funnelId={props.funnelId} publicPath={props.publicPath} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput id={id("alt")} label="Description (alt text)" value={block.alt} onChange={(alt) => set({ alt })} />
            <TextInput id={id("width")} label="Width (%)" type="number" value={String(block.widthPercent)} onChange={(value) => set({ widthPercent: Number(value) || 100 })} />
          </div>
          <TargetField id={id("href")} label="Link (optional)" value={block.href} onChange={(href) => set({ href })} props={props} />
        </div>
      );
    case "html":
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput id={id("title")} label="Name (for screen readers)" value={block.title} onChange={(title) => set({ title })} />
            <TextInput id={id("height")} label="Height (px)" type="number" hint="0 = fit the content." value={String(block.height)} onChange={(value) => set({ height: Number(value) || 0 })} />
          </div>
          <Labelled label="HTML" htmlFor={id("html")} hint="Runs in a sandbox: scripts and forms work, but cannot reach the page or its visitors' cookies.">
            <textarea id={id("html")} rows={8} spellCheck={false} className="block w-full rounded-md border border-line px-3 py-2 font-mono text-[12.5px]" value={block.html} onChange={(event) => set({ html: event.target.value })} />
          </Labelled>
        </div>
      );
    case "divider":
      return <p className="text-sm text-muted">A thin line. Use the style below for spacing.</p>;
    case "pricing":
      return (
        <div className="space-y-3">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <ItemList
            label="Packages"
            max={MAX_TIERS}
            items={block.tiers}
            blank={{ name: "", price: "", was: "", badge: "", features: "", bonuses: "", buttonText: "Buy now", url: "", highlight: false, newTab: false, tone: "accent" as const, imageAssetId: "", imageSrc: "", cardBg: null, cardText: null, buttonColor: null, buttonTextColor: null, buttonRadius: -1, uppercase: false, badgeImageAssetId: "", badgeImageSrc: "", offsetTop: 0, passParams: false, cardWidth: 0, featuresHeading: "", priceSize: 0, nameSize: 0 }}
            onChange={(tiers) => set({ tiers })}
            render={(tier, put, at) => (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextInput id={id(`t${at}-name`)} label="Package name" value={tier.name} onChange={(name) => put({ name })} />
                <TextInput id={id(`t${at}-badge`)} label="Badge" hint="e.g. Most popular. Empty = none." value={tier.badge} onChange={(badge) => put({ badge })} />
                <TextInput id={id(`t${at}-price`)} label="Price" placeholder="$197" value={tier.price} onChange={(price) => put({ price })} />
                <TextInput id={id(`t${at}-was`)} label="Was (crossed out)" placeholder="$314" value={tier.was} onChange={(was) => put({ was })} />
                <div className="sm:col-span-2">
                  <UploadField id={id(`t${at}-img`)} label="Package image" assetId={tier.imageAssetId} src={tier.imageSrc} onChange={(value) => put({ imageAssetId: value.assetId, imageSrc: value.src })} funnelId={props.funnelId} publicPath={props.publicPath} hint="Optional: a product shot above the package name." />
                </div>
                <TextInput id={id(`t${at}-fh`)} label="Line above the features" placeholder="HERE'S WHAT YOU'LL GET:" hint="Optional; shown small and letter-spaced." className="sm:col-span-2" value={tier.featuresHeading} onChange={(featuresHeading) => put({ featuresHeading })} />
                <Labelled label="What's included" htmlFor={id(`t${at}-features`)} hint="One per line. Start a line with ~ to show it crossed off (not in this package)." className="sm:col-span-2">
                  <textarea id={id(`t${at}-features`)} rows={4} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={tier.features} onChange={(event) => put({ features: event.target.value })} />
                </Labelled>
                <Labelled label="Bonuses" htmlFor={id(`t${at}-bonuses`)} hint="One per line: Bonus name | $99 (value optional). Start with ~ to show a bonus this package leaves out, crossed off." className="sm:col-span-2">
                  <textarea id={id(`t${at}-bonuses`)} rows={4} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={tier.bonuses} onChange={(event) => put({ bonuses: event.target.value })} />
                </Labelled>
                <TextInput id={id(`t${at}-button`)} label="Button text" value={tier.buttonText} onChange={(buttonText) => put({ buttonText })} />
                <TextInput id={id(`t${at}-url`)} label="Order link" type="url" placeholder="https://" value={tier.url} onChange={(url) => put({ url })} />
                <SelectInput id={id(`t${at}-tone`)} label="Button and border colour" value={tier.tone} options={TONE_OPTIONS} onChange={(tone) => put({ tone: tone as typeof tier.tone })} />
                <span className="hidden sm:block" />
                <Toggle label="Highlight this package" checked={tier.highlight} onChange={(highlight) => put({ highlight })} />
                <Toggle label="Open the order link in a new tab" checked={tier.newTab} onChange={(newTab) => put({ newTab })} />
                <Toggle label="Pass the visitor's tracking values (utm_…) to the order link" checked={tier.passParams} onChange={(passParams) => put({ passParams })} />
                <details className="sm:col-span-2">
                  <summary className="cursor-pointer text-sm font-semibold">Card and button look</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <ColorOrNone id={id(`t${at}-cbg`)} label="Card colour" value={tier.cardBg} onChange={(cardBg) => put({ cardBg })} noneLabel="Default" />
                    <ColorOrNone id={id(`t${at}-ctx`)} label="Card text" value={tier.cardText} onChange={(cardText) => put({ cardText })} noneLabel="Default" />
                    <TextInput id={id(`t${at}-w`)} label="This card's width (px)" type="number" hint="0 = the block's card width." value={String(tier.cardWidth)} onChange={(value) => put({ cardWidth: Math.max(0, Math.min(640, Number(value) || 0)) })} />
                    <TextInput id={id(`t${at}-ps`)} label="This price's size (px)" type="number" hint="0 = the block's price size." value={String(tier.priceSize)} onChange={(value) => put({ priceSize: Math.max(0, Math.min(120, Number(value) || 0)) })} />
                    <TextInput id={id(`t${at}-ns`)} label="This name's size (px)" type="number" hint="0 = the block's name size." value={String(tier.nameSize)} onChange={(value) => put({ nameSize: Math.max(0, Math.min(120, Number(value) || 0)) })} />
                    <TextInput id={id(`t${at}-off`)} label="Push down (px)" type="number" hint="Wide screens: a shorter card beside a taller one." value={String(tier.offsetTop)} onChange={(value) => put({ offsetTop: Math.max(0, Math.min(200, Number(value) || 0)) })} />
                    <ColorOrNone id={id(`t${at}-bbg`)} label="Button colour" value={tier.buttonColor} onChange={(buttonColor) => put({ buttonColor })} noneLabel="From the colour above" />
                    <ColorOrNone id={id(`t${at}-btx`)} label="Button text" value={tier.buttonTextColor} onChange={(buttonTextColor) => put({ buttonTextColor })} noneLabel="Automatic" />
                    <TextInput id={id(`t${at}-br`)} label="Button corner radius (px)" type="number" hint="-1 = the design's." value={String(tier.buttonRadius)} onChange={(value) => put({ buttonRadius: Math.max(-1, Math.min(40, Number(value))) })} />
                    <div className="sm:col-span-3">
                      <Toggle label="Button in CAPITAL LETTERS" checked={tier.uppercase} onChange={(uppercase) => put({ uppercase })} />
                    </div>
                    <div className="sm:col-span-3">
                      <UploadField id={id(`t${at}-badge-img`)} label="Badge image" assetId={tier.badgeImageAssetId} src={tier.badgeImageSrc} onChange={(value) => put({ badgeImageAssetId: value.assetId, badgeImageSrc: value.src })} funnelId={props.funnelId} publicPath={props.publicPath} hint="Optional: e.g. a “Best value” ribbon above the card." />
                    </div>
                  </div>
                </details>
              </div>
            )}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput id={id("cardWidth")} label="Card width (px)" type="number" hint="0 = cards share the row. e.g. 448 for two 28rem cards, centred." value={String(block.cardWidth)} onChange={(value) => set({ cardWidth: Math.max(0, Math.min(640, Number(value) || 0)) })} />
            <Toggle label="On phones, fold the packages (only the highlighted one starts open)" checked={block.phoneAccordion} onChange={(phoneAccordion) => set({ phoneAccordion })} />
            <SelectInput id={id("fstyle")} label="Features list" value={block.featureStyle} options={[{ value: "bullets", label: "Bullets" }, { value: "checks", label: "Check marks ✓" }]} onChange={(featureStyle) => set({ featureStyle })} />
            <Toggle label="Shadow under the cards" checked={block.cardShadow} onChange={(cardShadow) => set({ cardShadow })} />
            <TextInput id={id("priceSize")} label="Price size (px)" type="number" hint="0 = automatic (36–48)." value={String(block.priceSize)} onChange={(value) => set({ priceSize: Math.max(0, Math.min(120, Number(value) || 0)) })} />
            <SelectInput id={id("headAlign")} label="Package name and price" value={block.headAlign} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centred" }]} onChange={(headAlign) => set({ headAlign: headAlign as typeof block.headAlign })} />
            <ColorOrNone id={id("check")} label="Check mark colour" value={block.checkColor} onChange={(checkColor) => set({ checkColor })} noneLabel="Accent" />
            <TextInput id={id("nameSize")} label="Package name size (px)" type="number" hint="0 = automatic (24)." value={String(block.nameSize)} onChange={(value) => set({ nameSize: Math.max(0, Math.min(120, Number(value) || 0)) })} />
            <SelectInput id={id("wasStyle")} label="“Was” / “Normally” price colour" value={block.wasStyle} options={[{ value: "muted", label: "Card text, faded" }, { value: "highlight", label: "Highlight colour (e.g. red)" }]} onChange={(wasStyle) => set({ wasStyle: wasStyle as typeof block.wasStyle })} />
            <Toggle label="Cross out the “was” price" checked={block.wasStrike} onChange={(wasStrike) => set({ wasStrike })} />
            <Toggle label="Put the “was” price above the price" checked={block.wasAbove} onChange={(wasAbove) => set({ wasAbove })} />
            <SelectInput id={id("imagePlace")} label="Package image" value={block.imagePlace} options={[{ value: "top", label: "Top of the card" }, { value: "below-price", label: "Under the price" }]} onChange={(imagePlace) => set({ imagePlace: imagePlace as typeof block.imagePlace })} />
            <SelectInput id={id("phoneHead")} label="On phones, the open package shows" value={block.phoneHead} options={[{ value: "row", label: "A “name | price” row" }, { value: "full", label: "Its full name and price, as on wide screens" }]} onChange={(phoneHead) => set({ phoneHead: phoneHead as typeof block.phoneHead })} />
          </div>
          <Labelled label="Line under the packages" htmlFor={id("footnote")} hint="Optional, e.g. the guarantee.">
            <textarea id={id("footnote")} rows={2} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={block.footnote} onChange={(event) => set({ footnote: event.target.value })} />
          </Labelled>
        </div>
      );
    case "testimonials":
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
            <SelectInput id={id("cols")} label="Columns (wide screens)" value={String(block.columns)} options={[1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))} onChange={(value) => set({ columns: Number(value) })} />
            <Toggle label="Long quotes: first lines + Read more" checked={block.expandable} onChange={(expandable) => set({ expandable })} />
          </div>
          <ItemList
            label="Testimonials"
            max={MAX_ITEMS}
            items={block.items}
            blank={{ quote: "", name: "", role: "", rating: 5, photoAssetId: "", photoSrc: "" }}
            onChange={(items) => set({ items })}
            render={(item, put, at) => (
              <div className="grid gap-3 sm:grid-cols-3">
                <Labelled label="Quote" htmlFor={id(`q${at}`)} className="sm:col-span-3">
                  <textarea id={id(`q${at}`)} rows={3} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={item.quote} onChange={(event) => put({ quote: event.target.value })} />
                </Labelled>
                <TextInput id={id(`n${at}`)} label="Name" value={item.name} onChange={(name) => put({ name })} />
                <TextInput id={id(`r${at}`)} label="Title / location" value={item.role} onChange={(role) => put({ role })} />
                <SelectInput id={id(`s${at}`)} label="Stars" value={String(item.rating)} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: n ? "★".repeat(n) : "None" }))} onChange={(value) => put({ rating: Number(value) })} />
                <div className="sm:col-span-3">
                  <UploadField id={id(`p${at}`)} label="Photo" assetId={item.photoAssetId} src={item.photoSrc} onChange={(value) => put({ photoAssetId: value.assetId, photoSrc: value.src })} funnelId={props.funnelId} publicPath={props.publicPath} hint="Optional: shown as a small round photo." />
                </div>
              </div>
            )}
          />
        </div>
      );
    case "logos":
      return (
        <div className="space-y-3">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <ItemList
            label="Logos"
            max={MAX_ITEMS}
            items={block.items}
            blank={{ assetId: "", src: "", alt: "" }}
            onChange={(items) => set({ items })}
            render={(item, put, at) => (
              <div className="space-y-3">
                <UploadField id={id(`l${at}`)} label="Logo" assetId={item.assetId} src={item.src} onChange={(value) => put(value)} funnelId={props.funnelId} publicPath={props.publicPath} />
                <TextInput id={id(`a${at}`)} label="Name (alt text)" value={item.alt} onChange={(alt) => put({ alt })} />
              </div>
            )}
          />
        </div>
      );
    case "faq":
      return (
        <div className="space-y-3">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <ItemList
            label="Questions"
            max={MAX_ITEMS}
            items={block.items}
            blank={{ q: "", a: "" }}
            onChange={(items) => set({ items })}
            render={(item, put, at) => (
              <div className="space-y-3">
                <TextInput id={id(`fq${at}`)} label="Question" value={item.q} onChange={(q) => put({ q })} />
                <Labelled label="Answer" htmlFor={id(`fa${at}`)}>
                  <textarea id={id(`fa${at}`)} rows={3} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={item.a} onChange={(event) => put({ a: event.target.value })} />
                </Labelled>
              </div>
            )}
          />
        </div>
      );
    case "episodes":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
          <TextInput id={id("button")} label="Button text" hint="Empty = no button." value={block.buttonText} onChange={(buttonText) => set({ buttonText })} />
          <div className="sm:col-span-2">
            <TargetField id={id("target")} label="Buttons go to" value={block.target} onChange={(target) => set({ target })} props={props} />
          </div>
          <TextInput id={id("lockedButton")} label="Button on modules not open yet" hint="Empty = the same button text." value={block.lockedButtonText} onChange={(lockedButtonText) => set({ lockedButtonText })} />
          <SelectInput id={id("cols")} label="Columns (wide screens)" value={String(block.columns)} options={[2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))} onChange={(value) => set({ columns: Number(value) })} />
          <ColorOrNone id={id("cardBg")} label="Card colour" value={block.cardBg} onChange={(cardBg) => set({ cardBg })} noneLabel="Content box" />
          <SelectInput id={id("lockedStyle")} label="Button look on modules not open yet" value={block.lockedButtonStyle} options={[{ value: "same", label: "Same as the others" }, { value: "outline", label: "Dark outline with a padlock" }]} onChange={(lockedButtonStyle) => set({ lockedButtonStyle: lockedButtonStyle as typeof block.lockedButtonStyle })} />
          <ColorOrNone id={id("play")} label="Play circle on open modules" value={block.playColor} onChange={(playColor) => set({ playColor })} noneLabel="None" />
          <div className="sm:col-span-2">
            <Toggle label="Show each module's short description" checked={block.showSummary} onChange={(showSummary) => set({ showSummary })} hint={<>Write it on the <TabLink funnelId={props.funnelId} tab="days">Modules tab</TabLink> → the module → Short description.</>} />
          </div>
          <p className="text-xs text-muted sm:col-span-2">Shows every module as a card (thumbnail, label, title, description).</p>
        </div>
      );
    case "bonuses":
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <TextInput id={id("heading")} label="Heading" value={block.heading} onChange={(heading) => set({ heading })} />
            <TextInput id={id("valueLabel")} label="Value label" hint="Shown before each value, e.g. Value:" value={block.valueLabel} onChange={(valueLabel) => set({ valueLabel })} />
            <ColorOrNone id={id("cardBg")} label="Card colour" value={block.cardBg} onChange={(cardBg) => set({ cardBg })} noneLabel="Light tint" />
            <ColorOrNone id={id("check")} label="Check mark colour" value={block.checkColor} onChange={(checkColor) => set({ checkColor })} noneLabel="Accent" />
          </div>
          <Toggle label="Covers switch sides card by card (wide screens)" checked={block.alternate} onChange={(alternate) => set({ alternate })} hint="Each bonus can also pick its own side." />
          <TextInput id={id("coverWidth")} label="Cover width (px)" type="number" hint="120–480; default 320." value={String(block.coverWidth)} onChange={(value) => set({ coverWidth: Math.max(120, Math.min(480, Number(value) || 320)) })} />
          <ItemList
            label="Bonuses"
            max={MAX_ITEMS}
            items={block.items}
            blank={{ imageAssetId: "", imageSrc: "", value: "", title: "", bullets: "", side: "auto" as const }}
            onChange={(items) => set({ items })}
            render={(item, put, at) => (
              <div className="space-y-3">
                <UploadField id={id(`bn${at}`)} label="Cover" assetId={item.imageAssetId} src={item.imageSrc} onChange={(value) => put({ imageAssetId: value.assetId, imageSrc: value.src })} funnelId={props.funnelId} publicPath={props.publicPath} />
                <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                  <TextInput id={id(`bt${at}`)} label="Title" value={item.title} onChange={(title) => put({ title })} />
                  <TextInput id={id(`bv${at}`)} label="Value" placeholder="$36" value={item.value} onChange={(value) => put({ value })} />
                </div>
                <SelectInput id={id(`bs${at}`)} label="Cover on (wide screens)" value={item.side} options={[{ value: "auto", label: "Automatic (alternate setting)" }, { value: "left", label: "Left" }, { value: "right", label: "Right" }]} onChange={(side) => put({ side: side as typeof item.side })} />
                <Labelled label="Bullets" htmlFor={id(`bb${at}`)} hint="One per line, shown with check marks.">
                  <textarea id={id(`bb${at}`)} rows={4} className="block w-full rounded-md border border-line px-3 py-2 text-sm" value={item.bullets} onChange={(event) => put({ bullets: event.target.value })} />
                </Labelled>
              </div>
            )}
          />
        </div>
      );
    case "rating":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput id={id("heading")} label="Heading" hint="Optional." value={block.heading} onChange={(heading) => set({ heading })} />
          <span className="hidden sm:block" />
          <TextInput id={id("score")} label="Score" placeholder="4.9" value={block.score} onChange={(score) => set({ score })} />
          <SelectInput id={id("outOf")} label="Out of" value={String(block.outOf)} options={[5, 10].map((n) => ({ value: String(n), label: `${n} stars` }))} onChange={(value) => set({ outOf: Number(value) })} />
          <TextInput id={id("count")} label="Review count" placeholder="2,341 reviews" value={block.count} onChange={(count) => set({ count })} />
          <TextInput id={id("note")} label="Source" placeholder="on Trustpilot" value={block.note} onChange={(note) => set({ note })} />
          <p className="text-xs text-muted sm:col-span-2">Stars fill to the score (4.9 shows 4.9 of 5 stars). Only use real, verifiable ratings.</p>
        </div>
      );
  }
}

/** A repeatable list of rows (packages, testimonials, logos, questions): edit, reorder, add, remove. */
function ItemList<T extends Record<string, unknown>>({
  label,
  items,
  blank,
  max,
  onChange,
  render,
}: {
  label: string;
  items: T[];
  blank: T;
  max: number;
  onChange: (items: T[]) => void;
  render: (item: T, put: (patch: Partial<T>) => void, index: number) => ReactNode;
}) {
  const put = (index: number, patch: Partial<T>) => onChange(items.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, moved!);
    onChange(next);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{label}</legend>
      {items.map((item, index) => (
        <div key={index} className="rounded-lg border border-line p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              {label} {index + 1}
            </span>
            <span className="flex gap-1">
              <button type="button" className={small} disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${label} ${index + 1} up`}>
                ↑
              </button>
              <button type="button" className={small} disabled={index === items.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${label} ${index + 1} down`}>
                ↓
              </button>
              <button type="button" className={small} onClick={() => onChange(items.filter((_, at) => at !== index))}>
                Remove
              </button>
            </span>
          </div>
          {render(item, (patch) => put(index, patch), index)}
        </div>
      ))}
      {items.length < max ? (
        <button type="button" className={small} onClick={() => onChange([...items, structuredClone(blank)])}>
          + Add
        </button>
      ) : null}
    </fieldset>
  );
}

function BlockCard({
  block,
  index,
  count,
  open,
  toggle,
  props,
  onChange,
  onStyle,
  onMove,
  onDuplicate,
  onRemove,
}: {
  block: Block;
  index: number;
  count: number;
  open: boolean;
  toggle: () => void;
  props: HomeBuilderProps;
  onChange: (patch: Record<string, unknown>) => void;
  onStyle: (patch: Partial<BlockStyle>) => void;
  onMove: (delta: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const sortable = useSortable({ id: block.id, disabled: !props.canWrite });
  const style = { transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition, zIndex: sortable.isDragging ? 10 : undefined };
  return (
    <li ref={sortable.setNodeRef} style={style} className={`rounded-xl border bg-white ${sortable.isDragging ? "border-accent shadow-lg" : "border-line"}`} id={`block-${block.id}`}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        {props.canWrite ? (
          <button type="button" className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted hover:bg-canvas" aria-label={`Drag to reorder ${BLOCK_INFO[block.type].label}`} {...sortable.attributes} {...sortable.listeners}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
              <circle cx="7" cy="5" r="1.5" />
              <circle cx="13" cy="5" r="1.5" />
              <circle cx="7" cy="10" r="1.5" />
              <circle cx="13" cy="10" r="1.5" />
              <circle cx="7" cy="15" r="1.5" />
              <circle cx="13" cy="15" r="1.5" />
            </svg>
          </button>
        ) : null}
        <button type="button" onClick={toggle} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className="block text-xs font-semibold uppercase tracking-wider text-muted">
            {index + 1}. {BLOCK_INFO[block.type].label}
          </span>
          <span className="block truncate text-sm font-semibold">{blockSummary(block)}</span>
        </button>
        {props.canWrite ? (
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            <button type="button" className={small} onClick={() => onMove(-1)} disabled={index === 0} aria-label="Move up">
              ↑
            </button>
            <button type="button" className={small} onClick={() => onMove(1)} disabled={index === count - 1} aria-label="Move down">
              ↓
            </button>
            <button type="button" className={`${small} hidden sm:inline-flex`} onClick={onDuplicate} disabled={count >= MAX_BLOCKS}>
              Duplicate
            </button>
            <button type="button" className={`${small} sm:hidden`} onClick={onDuplicate} disabled={count >= MAX_BLOCKS} aria-label="Duplicate">
              ⧉
            </button>
            <button type="button" className={`${small} text-[#912018]`} onClick={onRemove} aria-label="Delete block">
              ✕
            </button>
          </div>
        ) : null}
      </div>
      {open ? (
        <fieldset disabled={!props.canWrite} className="space-y-3 border-t border-line p-3">
          <BlockFields block={block} set={onChange} props={props} />
          <StyleFields block={block} set={onStyle} props={props} />
        </fieldset>
      ) : null}
    </li>
  );
}

/** The Home page tab: ordered blocks with drag, up/down, duplicate and delete, and a live preview. */
export function HomeBuilder(props: HomeBuilderProps) {
  const router = useRouter();
  const [blocks, setBlocks] = useState<Block[]>(props.initial.blocks);
  const [shell, setShell] = useState(props.initial.shell);
  const [title, setTitle] = useState(props.initial.title);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(props.hasDraft);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const offer = props.target === "offer";
  const draft = useDraftSaver((payload: { blocks: Block[]; shell: boolean; title: string }) => (offer ? saveOfferDraft(props.funnelId, { blocks: payload.blocks }) : saveHomeDraft(props.funnelId, payload)));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const commit = (next: { blocks?: Block[]; shell?: boolean; title?: string }) => {
    const state = { blocks: next.blocks ?? blocks, shell: next.shell ?? shell, title: next.title ?? title };
    if (next.blocks) setBlocks(next.blocks);
    if (next.shell !== undefined) setShell(next.shell);
    if (next.title !== undefined) setTitle(next.title);
    setDirty(true);
    setMessage(null);
    draft.queue(state);
  };

  const add = (type: BlockType) => {
    const block = newBlock(type);
    commit({ blocks: [...blocks, block] });
    setOpen(block.id);
    requestAnimationFrame(() => document.getElementById(`block-${block.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    commit({ blocks: moveBlockTo(blocks, String(active.id), blocks.findIndex((block) => block.id === over.id)) });
  };

  const save = async () => {
    draft.cancel();
    setSaving(true);
    const result = offer ? await saveOfferSection(props.funnelId, { blocks }) : await saveHomePage(props.funnelId, { blocks, shell, title });
    setSaving(false);
    if (result.ok) {
      setDirty(false);
      setMessage({ kind: "ok", text: offer ? "Saved. The offer section is updated." : "Saved. The home page is updated." });
      router.refresh();
    } else setMessage({ kind: "error", text: result.error });
  };

  const discard = async () => {
    await discardDrafts(props.funnelId, offer ? "offer" : "home");
    window.location.reload();
  };

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        {offer ? (
          <section className="rounded-xl border border-line bg-white p-4">
            <h2 className="text-base font-semibold">Offer section</h2>
            <p className="mt-1 text-sm text-muted">
              Shown under every module's video (turn it off per module on the <TabLink funnelId={props.funnelId} tab="days">Modules tab</TabLink>). Buttons, the top bar and locked downloads can jump here with <code>#offer</code>. Pricing, testimonials, logos, FAQ and the episode grid live here.
            </p>
          </section>
        ) : (
          <section className="rounded-xl border border-line bg-white p-4">
            <h2 className="text-base font-semibold">Home page</h2>
            <p className="mt-1 text-sm text-muted">Visitors to this microsite's link (or custom domain) land here. The modules and pages sit around it, and the close page takes over when the funnel closes.</p>
            <fieldset disabled={!props.canWrite} className="mt-3 grid gap-3 sm:grid-cols-2">
              <Toggle label="Show the site header and module navigation above the blocks" checked={shell} onChange={(value) => commit({ shell: value })} />
              <TextInput id="home-title" label="Browser title" hint="Empty = the funnel name." value={title} onChange={(value) => commit({ title: value })} />
            </fieldset>
          </section>
        )}

        {props.canWrite ? (
          <section className="rounded-xl border border-line bg-white p-4">
            <h3 className="text-sm font-semibold">Add a block</h3>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {BLOCK_TYPES.map((type) => (
                <button key={type} type="button" disabled={blocks.length >= MAX_BLOCKS} onClick={() => add(type)} className="min-h-14 rounded-lg border border-line bg-white px-3 py-2 text-left hover:border-accent hover:bg-canvas disabled:opacity-40">
                  <span className="block text-sm font-semibold">+ {BLOCK_INFO[type].label}</span>
                  <span className="block text-xs leading-snug text-muted">{BLOCK_INFO[type].description}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <DndContext id="home-blocks" sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
          <SortableContext items={blocks.map((block) => block.id)} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2" aria-label={offer ? "Offer section blocks" : "Home page blocks"}>
              {blocks.map((block, index) => (
                <BlockCard
                  key={block.id}
                  block={block}
                  index={index}
                  count={blocks.length}
                  open={open === block.id}
                  toggle={() => setOpen(open === block.id ? null : block.id)}
                  props={props}
                  onChange={(patch) => commit({ blocks: updateBlock(blocks, block.id, patch) })}
                  onStyle={(patch) => commit({ blocks: updateBlock(blocks, block.id, { style: { ...block.style, ...patch } }) })}
                  onMove={(delta) => commit({ blocks: moveBlockBy(blocks, block.id, delta) })}
                  onDuplicate={() => commit({ blocks: duplicateBlock(blocks, block.id) })}
                  onRemove={() => {
                    if (window.confirm(`Delete this ${BLOCK_INFO[block.type].label} block?`)) commit({ blocks: removeBlock(blocks, block.id) });
                  }}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        {blocks.length === 0 ? <p className="rounded-xl border border-dashed border-line bg-white p-6 text-center text-sm text-muted">{offer ? "No offer section yet. Add a Pricing block to start." : "No blocks yet. Add a headline to start."}</p> : null}

        {props.canWrite ? (
          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/95 p-3 shadow-sm backdrop-blur">
            <button type="button" onClick={save} disabled={saving} className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white disabled:opacity-60">
              {saving ? "Saving…" : offer ? "Save offer section" : "Save home page"}
            </button>
            {dirty ? (
              <button type="button" onClick={discard} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-semibold">
                Discard changes
              </button>
            ) : null}
            <span className={`text-sm ${message?.kind === "error" ? "text-[#912018]" : message ? "text-[#067647]" : "text-muted"}`} role="status">
              {message?.text ?? (dirty ? "Unsaved changes." : "All changes saved.")}
            </span>
          </div>
        ) : null}
      </div>
      <div className="min-w-0 xl:sticky xl:top-4 xl:self-start">
        <LivePreview src={props.publicPath} version={draft.version} status={draft.status} />
      </div>
    </div>
  );
}
