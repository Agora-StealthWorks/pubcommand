import { CTA_KIND_COLORS, ctaLookOf, type CtaKind, type CtaLook, type CtaStyle } from "../../../../../modules/rooms/rooms";

/** What the CTA pictures draw (cta-preview.tsx). Plain data, so server pages can build it. */
export type CtaPreviewModel = {
  kind: CtaKind;
  headline: string;
  body: string;
  buttonText: string;
  colorBg: string;
  colorText: string;
  colorButton: string;
  colorButtonText: string;
  countdownEndsAt: string | null;
  look: CtaLook;
};

/** A stored CTA (or a new one) → a preview model, with the kind's starting colors for unset ones. */
export function ctaModel(cta: {
  kind: CtaKind;
  headline: string;
  body: string;
  buttonText: string;
  colorBg?: string | null;
  colorText?: string | null;
  colorButton?: string | null;
  colorButtonText?: string | null;
  countdownEndsAt: string | null;
  style?: CtaStyle | null;
}): CtaPreviewModel {
  const d = CTA_KIND_COLORS[cta.kind];
  return {
    kind: cta.kind,
    headline: cta.headline,
    body: cta.body,
    buttonText: cta.buttonText,
    colorBg: cta.colorBg ?? d.colorBg,
    colorText: cta.colorText ?? d.colorText,
    colorButton: cta.colorButton ?? d.colorButton,
    colorButtonText: cta.colorButtonText ?? d.colorButtonText,
    countdownEndsAt: cta.countdownEndsAt,
    look: ctaLookOf(cta.kind, cta.style, cta.countdownEndsAt),
  };
}

