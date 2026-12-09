"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  CTA_BADGES,
  CTA_KIND_COLORS,
  CTA_KIND_FIELDS,
  CTA_KIND_WORDS,
  CTA_KINDS,
  ctaLookOf,
  normalizeColor,
  withOpacity,
  type CtaBadge,
  type CtaKind,
  type CtaStyle,
} from "../../../../../modules/rooms/rooms";
import { HexColorInput } from "@/components/hex-color-input";
import type { CtaPreviewModel } from "./cta-model";

/**
 * Pictures of calls-to-action as viewers see them, close to Webinar Rooms' own drawing: on the CTA
 * cards, in the editor (updating as you type) and in Live controls ("What viewers see now").
 */

// Button effects. Motion stops for people who ask their device for less of it.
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

const BADGE_SVG: Record<CtaBadge, ReactNode> = {
  visa: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#fff" stroke="#d6d6d6" />
      <text x="30" y="25" textAnchor="middle" fontFamily="Arial" fontWeight="900" fontStyle="italic" fontSize="16" fill="#1A1F71">
        VISA
      </text>
    </svg>
  ),
  mastercard: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#fff" stroke="#d6d6d6" />
      <circle cx="24" cy="19" r="10" fill="#EB001B" />
      <circle cx="36" cy="19" r="10" fill="#F79E1B" fillOpacity=".9" />
    </svg>
  ),
  amex: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#2E77BC" />
      <text x="30" y="24" textAnchor="middle" fontFamily="Arial" fontWeight="900" fontSize="12" fill="#fff">
        AMEX
      </text>
    </svg>
  ),
  discover: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#fff" stroke="#d6d6d6" />
      <text x="7" y="23" fontFamily="Arial" fontWeight="700" fontSize="9" fill="#222">
        DISC
      </text>
      <circle cx="38" cy="19.5" r="5" fill="#F47216" />
      <text x="44" y="23" fontFamily="Arial" fontWeight="700" fontSize="9" fill="#222">
        VER
      </text>
    </svg>
  ),
  applepay: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#000" />
      <text x="30" y="24" textAnchor="middle" fontFamily="-apple-system,Arial" fontWeight="600" fontSize="13" fill="#fff">
        Pay
      </text>
    </svg>
  ),
  googlepay: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#fff" stroke="#d6d6d6" />
      <text x="30" y="24" textAnchor="middle" fontFamily="Arial" fontWeight="700" fontSize="12" fill="#5f6368">
        <tspan fill="#4285F4">G</tspan> Pay
      </text>
    </svg>
  ),
  paypal: (
    <svg viewBox="0 0 60 38">
      <rect width="60" height="38" rx="5" fill="#fff" stroke="#d6d6d6" />
      <text x="30" y="24" textAnchor="middle" fontFamily="Arial" fontWeight="900" fontStyle="italic" fontSize="12">
        <tspan fill="#003087">Pay</tspan>
        <tspan fill="#009CDE">Pal</tspan>
      </text>
    </svg>
  ),
  secure: (
    <svg viewBox="0 0 112 38">
      <rect width="112" height="38" rx="5" fill="#fff" stroke="#2e8b57" />
      <path d="M12 17v-3a6 6 0 0 1 12 0v3" fill="none" stroke="#2e8b57" strokeWidth="2.4" />
      <rect x="9" y="17" width="18" height="13" rx="2" fill="#2e8b57" />
      <text x="33" y="17" fontFamily="Arial" fontWeight="700" fontSize="9.5" fill="#2e8b57">
        SECURE
      </text>
      <text x="33" y="29" fontFamily="Arial" fontSize="9" fill="#2e8b57">
        CHECKOUT
      </text>
    </svg>
  ),
};

function Badges({ badges, center }: { badges: CtaBadge[]; center: boolean }) {
  if (!badges.length) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${center ? "justify-center" : ""}`}>
      {badges.map((b) => (
        <span key={b} className={`block h-6 ${b === "secure" ? "w-[70px]" : "w-[38px]"}`}>
          {BADGE_SVG[b]}
        </span>
      ))}
    </div>
  );
}

/** The current time, ticking each second; null until the page is running in the browser (no mismatch with the server's render). */
function useNow(on: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

function clock(endsAt: string | null, now: number | null): string {
  if (now === null) return "--:--:--";
  const end = endsAt ? new Date(endsAt).getTime() : NaN;
  const left = Number.isFinite(end) ? Math.max(0, Math.floor((end - now) / 1000)) : 15 * 60;
  return [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

function Timer({ m, now, strip = false }: { m: CtaPreviewModel; now: number | null; strip?: boolean }) {
  const time = <span className="font-semibold tabular-nums tracking-wide [font-size:1.2em]">{clock(m.countdownEndsAt, now)}</span>;
  if (strip)
    return (
      <div className="bg-black/80 px-3 py-1 text-center text-xs font-semibold uppercase tracking-wider text-white">
        {m.look.countdown.label} {time}
      </div>
    );
  return (
    <div className="whitespace-nowrap text-xs font-semibold">
      {m.look.countdown.label} {time}
    </div>
  );
}

function ButtonEl({ m, small = false }: { m: CtaPreviewModel; small?: boolean }) {
  if (!m.buttonText) return null;
  const b = m.look.button;
  const style = {
    background: m.colorButton,
    color: m.colorButtonText,
    borderRadius: small ? Math.min(b.radius, 12) : b.radius,
    fontSize: small ? Math.min(b.fontSize, 18) : b.fontSize,
    "--pcfx": m.colorButton,
  } as CSSProperties;
  return (
    <span
      className={`inline-flex min-h-10 items-center justify-center px-5 py-2 font-bold leading-tight [overflow-wrap:anywhere] ${b.fullWidth && !small ? "w-full" : ""} ${b.effect === "none" ? "" : `pcfx-${b.effect}`}`}
      style={style}
    >
      {m.buttonText}
    </span>
  );
}

/** A Button or Pop-up: the box with its image, headline, timer, button, small print, icons and subtext. */
function BoxCta({ m, now, onClose }: { m: CtaPreviewModel; now: number | null; onClose?: () => void }) {
  const l = m.look;
  const boxed = m.kind === "POPUP" || l.box.show;
  const center = l.align === "center";
  const cdOn = l.countdown.on;
  const at = (p: string) => (cdOn && l.countdown.position === p ? <Timer m={m} now={now} /> : null);
  const frame: CSSProperties = boxed
    ? {
        background: withOpacity(m.colorBg, l.box.opacity),
        color: m.colorText,
        border: l.box.borderStyle === "none" ? 0 : `${l.box.borderWidth}px ${l.box.borderStyle} ${l.box.borderColor}`,
        borderRadius: l.box.radius,
        padding: "18px 20px",
      }
    : { color: m.colorText };
  const img = l.image ? <img src={l.image.url} alt="" className={`h-auto rounded ${l.image.position === "top" ? "w-24" : "w-full max-w-[150px]"}`} /> : null;
  const inner = (
    <div className={`flex min-w-0 flex-1 flex-col gap-2 ${center ? "items-center text-center" : "items-start text-left"}`}>
      {at("top")}
      {l.image?.position === "top" ? img : null}
      {m.headline ? <p className="text-lg font-bold leading-snug [overflow-wrap:anywhere]">{m.headline}</p> : null}
      {at("above")}
      <ButtonEl m={m} />
      {at("below")}
      {l.finePrint ? <p className="text-[11px] opacity-80 [overflow-wrap:anywhere]">{l.finePrint}</p> : null}
      <Badges badges={l.badges} center={center} />
      {m.body ? <p className="text-sm opacity-90 [overflow-wrap:anywhere]">{m.body}</p> : null}
    </div>
  );
  const side = l.image && l.image.position !== "top";
  return (
    <div className={`relative w-full ${side ? "flex items-center gap-4" : ""}`} style={frame}>
      {m.kind === "POPUP" && l.closable ? (
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-1 text-xl leading-none opacity-80">
          ×
        </button>
      ) : null}
      {side && l.image?.position === "left" ? img : null}
      {inner}
      {side && l.image?.position === "right" ? img : null}
    </div>
  );
}

function BannerCta({ m, now }: { m: CtaPreviewModel; now: number | null }) {
  const cd = m.look.countdown;
  return (
    <div>
      {cd.on && cd.position === "top" ? <Timer m={m} now={now} strip /> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-left" style={{ background: m.colorBg, color: m.colorText }}>
        {cd.on && cd.position === "left" ? <Timer m={m} now={now} /> : null}
        {m.headline ? <strong className="text-base font-bold uppercase tracking-wide">{m.headline}</strong> : null}
        <span className="min-w-0 flex-[1_1_12rem] text-sm">{m.body}</span>
        {cd.on && cd.position === "button" ? <Timer m={m} now={now} /> : null}
        <ButtonEl m={m} small />
      </div>
    </div>
  );
}

function PinnedCta({ m }: { m: CtaPreviewModel }) {
  return (
    <div className="w-full rounded border-l-[3px] px-3 py-2 text-left text-sm" style={{ background: m.colorBg, color: m.colorText, borderColor: m.colorButton }}>
      {m.headline ? <b>{m.headline} </b> : null}
      {m.body}
      {m.buttonText ? (
        <>
          {" "}
          <span className="font-semibold underline" style={{ color: m.colorButton }}>
            {m.buttonText}
          </span>
        </>
      ) : null}
      {m.look.afterText ? ` ${m.look.afterText}` : null}
    </div>
  );
}

function HighlightCta({ m }: { m: CtaPreviewModel }) {
  return (
    <div className="rounded-md px-3 py-2 text-sm font-semibold" style={{ background: withOpacity(m.colorBg, m.look.box.opacity), color: m.colorText }}>
      {m.headline}
    </div>
  );
}

/** One CTA on its own (for the cards). */
export function CtaView({ model, onClose }: { model: CtaPreviewModel; onClose?: () => void }) {
  const now = useNow(model.look.countdown.on);
  return (
    <>
      <style>{EFFECT_CSS}</style>
      {model.kind === "BANNER" ? (
        <BannerCta m={model} now={now} />
      ) : model.kind === "PINNED" ? (
        <PinnedCta m={model} />
      ) : model.kind === "HIGHLIGHT" ? (
        <HighlightCta m={model} />
      ) : (
        <BoxCta m={model} now={now} onClose={onClose} />
      )}
    </>
  );
}

/**
 * A room as viewers see it: the banner above the video, a pop-up or highlight over it, the button
 * and the pinned note below. `phone` narrows it.
 */
export function RoomStage({ showing, phone = false, live = true }: { showing: CtaPreviewModel[]; phone?: boolean; live?: boolean }) {
  const [closed, setClosed] = useState(false);
  const first = (kinds: CtaKind[]) => showing.find((c) => kinds.includes(c.kind));
  const banner = first(["BANNER"]);
  const over = first(["POPUP", "HIGHLIGHT"]);
  const button = first(["BUTTON"]);
  const pinned = first(["PINNED"]);
  return (
    <div className={`mx-auto overflow-hidden rounded-lg border border-line bg-[#f3ede1] ${phone ? "max-w-[22rem]" : ""}`}>
      {banner ? <CtaView model={banner} /> : null}
      <div className="relative grid aspect-video place-items-center bg-gradient-to-b from-[#1a2b45] to-[#0b1424] text-white/50">
        {live ? <span className="absolute left-2 top-2 rounded bg-[#b42318] px-1.5 py-0.5 text-[10px] font-bold text-white">LIVE</span> : null}
        <span aria-hidden="true">▶</span>
        {over && !(over.kind === "POPUP" && closed) ? (
          <div className={`absolute inset-x-3 bottom-3 flex justify-center ${over.kind === "POPUP" ? "origin-bottom scale-[.85]" : ""}`}>
            <div className="w-full max-w-[26rem]">
              <CtaView model={over} onClose={() => setClosed(true)} />
            </div>
          </div>
        ) : null}
        {over?.kind === "POPUP" && closed ? (
          <div className="absolute bottom-3 rounded bg-black/60 px-2.5 py-1.5 text-xs text-white">
            Viewer closed it. It comes back if you fire it again.{" "}
            <button type="button" className="text-[#c49a4e] underline" onClick={() => setClosed(false)}>
              Show again
            </button>
          </div>
        ) : null}
      </div>
      <div className="space-y-3 p-3">
        {button ? <CtaView model={button} /> : null}
        {pinned ? (
          <div>
            <p className="mb-1 text-[11px] text-[#10213a]/60">Top of chat</p>
            <CtaView model={pinned} />
          </div>
        ) : null}
        {!button && !pinned ? <p className="text-center text-xs text-[#10213a]/60">Chat and the button area sit here</p> : null}
      </div>
    </div>
  );
}

// The editor ------------------------------------------------------------------------------------

function num(data: FormData, key: string, fallback: number): number {
  const raw = data.get(key);
  const v = Number(raw);
  return raw === null || raw === "" || !Number.isFinite(v) ? fallback : v;
}

/** Sample words so a new CTA's preview shows its look before anything is typed (preview only). */
const SAMPLE: Record<CtaKind, { headline: string; body: string; buttonText: string }> = {
  BUTTON: { headline: "Become a founding member", body: "", buttonText: "Claim my spot" },
  BANNER: { headline: "Founding offer", body: "Half off for the first 100 members", buttonText: "Join now" },
  POPUP: { headline: "Special offer for viewers", body: "", buttonText: "Claim my spot" },
  PINNED: { headline: "Today only:", body: "the founding member offer.", buttonText: "See it here" },
  HIGHLIGHT: { headline: "Watch for the chart at minute 12", body: "", buttonText: "" },
};

function readForm(form: HTMLFormElement, stored: { image: string | null }, picked: string | null, zoneOffsetMs: number, sample: boolean): CtaPreviewModel {
  const data = new FormData(form);
  const kindRaw = String(data.get("kind") ?? "BUTTON");
  const kind = (CTA_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as CtaKind) : "BUTTON";
  const has = CTA_KIND_FIELDS[kind];
  const d = CTA_KIND_COLORS[kind];
  const color = (key: keyof typeof d) => normalizeColor(String(data.get(key) ?? "")) ?? d[key];
  const cdOn = has.countdown && data.get("countdownOn") === "on";
  const endLocal = String(data.get("countdownEndsAt") ?? "");
  // The editor's clock time is in the organization's zone; the offset turns it into a real instant.
  const endMs = endLocal ? Date.parse(`${endLocal}:00Z`) - zoneOffsetMs : NaN;
  const image = data.get("imageRemove") === "on" ? null : (picked ?? stored.image);
  const style: CtaStyle = {
    box: {
      show: kind === "POPUP" || (has.boxToggle && data.get("styleBox") === "on"),
      opacity: num(data, "styleOpacity", 100),
      borderStyle: (String(data.get("styleBorder") ?? "none") || "none") as NonNullable<CtaStyle["box"]>["borderStyle"],
      borderColor: normalizeColor(String(data.get("styleBorderColor") ?? "")) ?? undefined,
      borderWidth: num(data, "styleBorderWidth", 2),
      radius: num(data, "styleBoxRadius", 12),
    },
    button: {
      fontSize: Math.min(40, Math.max(12, num(data, "styleFontSize", 18))),
      radius: num(data, "styleButtonRadius", 8),
      fullWidth: has.fullWidth && data.get("styleFullWidth") === "on",
      effect: has.buttonLook ? ((String(data.get("styleEffect") ?? "none") || "none") as NonNullable<CtaStyle["button"]>["effect"]) : "none",
    },
    align: !has.center || data.get("styleCenter") === "on" ? "center" : "left",
    finePrint: has.finePrint ? String(data.get("styleFinePrint") ?? "") : "",
    afterText: has.afterText ? String(data.get("styleAfterText") ?? "") : "",
    badges: has.badges ? (data.getAll("styleBadges").map(String).filter((b) => (CTA_BADGES as readonly string[]).includes(b)) as CtaBadge[]) : [],
    image: has.image && image ? { url: image, position: (String(data.get("imagePosition") ?? "top") || "top") as "top" | "left" | "right" } : null,
    closable: data.get("closable") === "on",
    countdown: cdOn ? { label: String(data.get("countdownLabel") ?? ""), position: String(data.get("countdownPosition") ?? "top") as "top", hideWhenDone: true } : undefined,
  };
  return {
    kind,
    headline: String(data.get("headline") ?? "") || (sample ? SAMPLE[kind].headline : ""),
    body: has.body ? String(data.get("body") ?? "") || (sample ? SAMPLE[kind].body : "") : "",
    buttonText: has.button ? String(data.get("buttonText") ?? "") || (sample ? SAMPLE[kind].buttonText : "") : "",
    colorBg: color("colorBg"),
    colorText: color("colorText"),
    colorButton: color("colorButton"),
    colorButtonText: color("colorButtonText"),
    countdownEndsAt: cdOn ? (Number.isFinite(endMs) ? new Date(endMs).toISOString() : null) : null,
    look: ctaLookOf(kind, style, cdOn ? "on" : null),
  };
}

/** Show only the parts of the form for this kind; a hidden part's fields are switched off so they don't send. */
function applyKind(form: HTMLFormElement, kind: CtaKind) {
  form.querySelectorAll<HTMLFieldSetElement>("fieldset[data-kinds]").forEach((el) => {
    const on = (el.dataset.kinds ?? "").split(" ").includes(kind);
    el.hidden = !on;
    el.disabled = !on;
  });
  form.querySelectorAll<HTMLElement>("[data-word]").forEach((el) => {
    const word = CTA_KIND_WORDS[kind][el.dataset.word as keyof (typeof CTA_KIND_WORDS)[CtaKind]];
    if (word) el.textContent = word;
  });
  const trigger = form.querySelector<HTMLSelectElement>("[name=trigger]")?.value ?? "MANUAL";
  form.querySelectorAll<HTMLElement>("[data-triggers]").forEach((el) => {
    el.hidden = !(el.dataset.triggers ?? "").split(" ").includes(trigger);
  });
  const cd = form.querySelector<HTMLInputElement>("[name=countdownOn]");
  form.querySelectorAll<HTMLElement>("[data-countdown]").forEach((el) => {
    el.hidden = !cd?.checked;
  });
}

/**
 * Sits inside the CTA editor form: redraws the preview as fields change, shows only the settings the
 * chosen kind has, and switches the starting colors when a new CTA changes kind.
 */
export function CtaLivePreview({ initial, storedImage, isNew, zoneOffsetMs }: { initial: CtaPreviewModel; storedImage: string | null; isNew: boolean; zoneOffsetMs: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [model, setModel] = useState(initial);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    let picked: string | null = null;
    let kind = initial.kind;
    const update = (event?: Event) => {
      const target = event?.target as HTMLInputElement | null;
      if (target?.name === "imageFile") {
        if (picked) URL.revokeObjectURL(picked);
        const file = target.files?.[0];
        picked = file ? URL.createObjectURL(file) : null;
      }
      kind = String(new FormData(form).get("kind") ?? kind) as CtaKind;
      applyKind(form, kind);
      // Color boxes keep their value in a hidden input that React updates after this event: read on the next tick.
      setTimeout(() => setModel(readForm(form, { image: storedImage }, picked, zoneOffsetMs, isNew)), 0);
    };
    update();
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("pc-color", update);
    return () => {
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
      if (picked) URL.revokeObjectURL(picked);
    };
  }, [initial.kind, isNew, storedImage, zoneOffsetMs]);
  return (
    <div ref={ref} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Preview</p>
        <div className="flex overflow-hidden rounded-lg border border-line text-xs" role="group" aria-label="Preview size">
          {(["Computer", "Phone"] as const).map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={phone === (label === "Phone")}
              onClick={() => setPhone(label === "Phone")}
              className={`min-h-9 px-3 ${phone === (label === "Phone") ? "bg-ink text-white" : "bg-white text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <RoomStage showing={[model]} phone={phone} />
      <p className="text-xs text-muted">Shown in the room&apos;s own Branding. Effects stop for viewers who turn motion off.</p>
    </div>
  );
}

/** A select that submits its form as soon as something is picked (the first option, value "__", is a prompt). */
export function SubmitOnChange({ name, label, className, children }: { name: string; label: string; className?: string; children: ReactNode }) {
  return (
    <select
      name={name}
      aria-label={label}
      className={className}
      defaultValue="__"
      onChange={(e) => {
        if (e.currentTarget.value !== "__") e.currentTarget.form?.requestSubmit();
      }}
    >
      {children}
    </select>
  );
}

/**
 * A CTA color (swatch + typed hex code). On a new CTA it switches to the picked kind's starting color;
 * an edited CTA keeps its own.
 */
export function KindColor({ name, label, value, isNew, word }: { name: keyof (typeof CTA_KIND_COLORS)[CtaKind]; label: string; value: string; isNew: boolean; word?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(value);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form || !isNew) return;
    let kind = String(new FormData(form).get("kind") ?? "");
    const onChange = (e: Event) => {
      if ((e.target as HTMLInputElement | null)?.name !== "kind") return;
      const next = (e.target as HTMLInputElement).value as CtaKind;
      if (next === kind || !CTA_KIND_COLORS[next]) return;
      kind = next;
      setStart(CTA_KIND_COLORS[next][name]);
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, [isNew, name]);
  useEffect(() => {
    // Tell the preview a color changed without a typed event (kind switch remount).
    ref.current?.closest("form")?.dispatchEvent(new Event("pc-color"));
  }, [start]);
  return (
    <div ref={ref} className="space-y-1">
      <span className="text-sm" data-word={word}>
        {label}
      </span>
      <HexColorInput key={start} name={name} defaultValue={start} label={label} />
    </div>
  );
}

/** A plain color (swatch + typed hex code), e.g. the border color. */
export function ColorField({ name, label, value }: { name: string; label: string; value: string }) {
  return (
    <div className="space-y-1">
      <span className="text-sm">{label}</span>
      <HexColorInput name={name} defaultValue={value} label={label} />
    </div>
  );
}
