"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CTA_BADGE_LABELS,
  CTA_COLOR_FIELDS,
  CTA_KIND_HAS_BOX,
  CTA_KINDS,
  ctaStyleOf,
  normalizeColor,
  withOpacity,
  type CtaBadge,
  type CtaKind,
  type CtaStyle,
} from "../../../../../modules/rooms/rooms";

/**
 * A close-enough picture of a call-to-action as viewers see it (Webinar Rooms draws the real one).
 * Used small on the CTA cards and large, updating as you type, in the editor.
 */

export type CtaPreviewModel = {
  kind: CtaKind;
  headline: string;
  body: string;
  buttonText: string;
  colorBg: string | null;
  colorText: string | null;
  colorButton: string | null;
  colorButtonText: string | null;
  style: CtaStyle;
};

const FALLBACK = Object.fromEntries(CTA_COLOR_FIELDS.map((f) => [f.key, f.fallback])) as Record<(typeof CTA_COLOR_FIELDS)[number]["key"], string>;

// Button effects. Motion is switched off for people who ask their device for less of it.
const EFFECT_CSS = `
.pcfx-pulse{animation:pcfx-pulse 1.6s ease-in-out infinite}
@keyframes pcfx-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.pcfx-glow{animation:pcfx-glow 1.8s ease-in-out infinite}
@keyframes pcfx-glow{0%,100%{box-shadow:0 0 0 0 var(--pcfx)}50%{box-shadow:0 0 18px 4px var(--pcfx)}}
.pcfx-shake{animation:pcfx-shake 2.6s ease-in-out infinite}
@keyframes pcfx-shake{0%,84%,100%{transform:translateX(0)}86%,90%,94%{transform:translateX(-4px)}88%,92%,96%{transform:translateX(4px)}}
.pcfx-bounce{animation:pcfx-bounce 1.4s ease-in-out infinite}
@keyframes pcfx-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
.pcfx-shine{position:relative;overflow:hidden}
.pcfx-shine::after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.55) 50%,transparent 70%);transform:translateX(-100%);animation:pcfx-shine 2.4s ease-in-out infinite}
@keyframes pcfx-shine{0%,40%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
@media (prefers-reduced-motion:reduce){.pcfx-pulse,.pcfx-glow,.pcfx-shake,.pcfx-bounce,.pcfx-shine::after{animation:none}}
`;

function Badge({ badge }: { badge: CtaBadge }) {
  return (
    <span className="inline-flex items-center rounded border border-black/15 bg-white px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#1a1f36]">
      {badge === "secure" ? "🔒 " : ""}
      {CTA_BADGE_LABELS[badge]}
    </span>
  );
}

export function CtaPreview({ model, compact = false }: { model: CtaPreviewModel; compact?: boolean }) {
  const s = model.style;
  const bg = model.colorBg ?? FALLBACK.colorBg;
  const text = model.colorText ?? FALLBACK.colorText;
  const button = model.colorButton ?? FALLBACK.colorButton;
  const buttonText = model.colorButtonText ?? FALLBACK.colorButtonText;
  const hasBox = CTA_KIND_HAS_BOX[model.kind];
  const boxed = hasBox && s.box.show;
  const scale = compact ? 0.7 : 1;
  const boxStyle: CSSProperties = boxed
    ? {
        background: withOpacity(bg, s.box.opacity),
        color: text,
        borderStyle: s.box.borderStyle === "none" ? undefined : s.box.borderStyle,
        borderWidth: s.box.borderStyle === "none" ? 0 : s.box.borderWidth,
        borderColor: s.box.borderColor,
        borderRadius: s.box.radius,
      }
    : hasBox
      ? { color: "#1a1f36" }
      : { background: bg, color: text, borderRadius: 8 };
  const effect = s.button.effect === "none" ? "" : `pcfx-${s.button.effect}`;
  const buttonStyle = { background: button, color: buttonText, borderRadius: s.button.radius, fontSize: Math.round(s.button.fontSize * scale), "--pcfx": button } as CSSProperties;
  const align = s.align === "left" ? "items-start text-left" : "items-center text-center";
  return (
    <div className={`flex flex-col gap-2 ${compact ? "p-3" : "p-4"} ${align}`} style={boxStyle}>
      <style>{EFFECT_CSS}</style>
      {model.headline ? <p className={`font-bold leading-snug [overflow-wrap:anywhere] ${compact ? "text-sm" : "text-lg"}`}>{model.headline}</p> : null}
      {!hasBox && model.body ? <p className="text-xs opacity-90 [overflow-wrap:anywhere]">{model.body}</p> : null}
      {model.buttonText ? (
        <span
          className={`inline-flex min-h-9 items-center justify-center px-4 py-2 font-bold [overflow-wrap:anywhere] ${s.button.width === "full" ? "w-full" : ""} ${effect}`}
          style={buttonStyle}
        >
          {model.buttonText}
        </span>
      ) : null}
      {hasBox && s.finePrint ? <p className="text-[11px] opacity-80 [overflow-wrap:anywhere]">{s.finePrint}</p> : null}
      {hasBox && s.badges.length ? (
        <div className={`flex flex-wrap gap-1 ${s.align === "left" ? "" : "justify-center"}`}>
          {s.badges.map((b) => (
            <Badge key={b} badge={b} />
          ))}
        </div>
      ) : null}
      {hasBox && model.body ? <p className="text-xs opacity-90 [overflow-wrap:anywhere]">{model.body}</p> : null}
    </div>
  );
}

function num(data: FormData, key: string, fallback: number): number {
  const v = Number(data.get(key));
  return data.get(key) === null || data.get(key) === "" || !Number.isFinite(v) ? fallback : v;
}

function own(data: FormData, key: string): string | null {
  return data.get(`${key}Own`) === "on" ? normalizeColor(String(data.get(key) ?? "")) : null;
}

/** The editor's form → a preview model, leniently (half-typed values fall back to defaults). */
function readForm(form: HTMLFormElement): CtaPreviewModel {
  const data = new FormData(form);
  const kindRaw = String(data.get("kind") ?? "BUTTON");
  const kind = (CTA_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as CtaKind) : "BUTTON";
  const effect = String(data.get("styleEffect") ?? "none");
  const border = String(data.get("styleBorder") ?? "none");
  return {
    kind,
    headline: String(data.get("headline") ?? ""),
    body: String(data.get("body") ?? ""),
    buttonText: String(data.get("buttonText") ?? ""),
    colorBg: own(data, "colorBg"),
    colorText: own(data, "colorText"),
    colorButton: own(data, "colorButton"),
    colorButtonText: own(data, "colorButtonText"),
    style: ctaStyleOf({
      box: {
        show: data.get("styleBox") === "on",
        opacity: num(data, "styleOpacity", 100),
        borderStyle: border as CtaStyle["box"]["borderStyle"],
        borderColor: normalizeColor(String(data.get("styleBorderColor") ?? "")) ?? undefined,
        borderWidth: num(data, "styleBorderWidth", 1),
        radius: num(data, "styleBoxRadius", 12),
      },
      button: {
        fontSize: Math.min(40, Math.max(12, num(data, "styleFontSize", 18))),
        radius: num(data, "styleButtonRadius", 8),
        width: data.get("styleFullWidth") === "on" ? "full" : "auto",
        effect: effect as CtaStyle["button"]["effect"],
      },
      finePrint: String(data.get("styleFinePrint") ?? ""),
      badges: data.getAll("styleBadges").map(String),
      align: data.get("styleAlign") === "left" ? "left" : "center",
    }),
  };
}

/**
 * Sits inside the CTA editor form and redraws the preview as fields change. It also shows or hides
 * the parts of the form marked `data-cta-box` (box, card logos, small print) for kinds without a box.
 */
export function CtaLivePreview({ initial }: { initial: CtaPreviewModel }) {
  const ref = useRef<HTMLDivElement>(null);
  const [model, setModel] = useState(initial);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const update = () => {
      const next = readForm(form);
      setModel(next);
      const boxed = CTA_KIND_HAS_BOX[next.kind];
      form.querySelectorAll<HTMLElement>("[data-cta-box]").forEach((el) => {
        el.hidden = !boxed;
      });
    };
    update();
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    return () => {
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
    };
  }, []);
  return (
    <div ref={ref} className="space-y-1.5">
      <p className="text-sm font-medium">Preview</p>
      <div className="rounded-lg border border-line bg-[repeating-conic-gradient(#f2f4f7_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-3">
        <CtaPreview model={model} />
      </div>
      <p className="text-xs text-muted">Close to what viewers see; the room&apos;s fonts and size can differ a little.</p>
    </div>
  );
}
