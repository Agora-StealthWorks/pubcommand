import { NextResponse } from "next/server";
import { tenantDb } from "@pubcommand/db";
import { readAgentPassFromRequest } from "@/lib/auth";
import { decodeInlineImage, fetchRemoteImage } from "@/features/agents/remote-image";
import { funnelDesign, loadFunnelForBrand } from "@/features/funnels/data";
import { funnelLinks, funnelsAccess } from "@/features/funnels/guard";
import { saveDesign, saveHomePage, saveOfferSection, uploadFunnelImage } from "@/features/funnels/site-actions";
import { listSmsForms } from "@/features/funnels/sms-data";
import { BLOCK_ALIGNS, BLOCK_DEFAULTS, BLOCK_GRADIENTS, BLOCK_INFO, BLOCK_PADDINGS, BLOCK_TYPES, BLOCK_WIDTHS, BUTTON_SIZES, PHOTO_SHAPES, RADIAL_POSITIONS, TONES, normalizeBlocks } from "../../../../../../../../../../modules/funnels/blocks";
import {
  ACTIVE_STYLES,
  ALIGNS,
  BUTTON_SIZES as DESIGN_BUTTON_SIZES,
  BUTTON_STYLES,
  COUNTDOWN_SIZES,
  FONTS,
  FONT_KEYS,
  GRADIENT_DIRS,
  HEADER_WIDTHS,
  IMAGE_FITS,
  IMAGE_POSITIONS,
  LABEL_FONTS,
  LOCKED_STYLES,
  LOGO_LINKS,
  NAV_FADES,
  THUMB_STYLES,
  TITLE_PLACEMENTS,
} from "../../../../../../../../../../modules/funnels/design";
import { withBufferedBody } from "@/lib/buffered-body";

/**
 * The funnel builder's Design, Home page and Offer section editors for AI agents. Those editors
 * save structured data from the browser (no HTML form), so the page bridge's submit_form cannot
 * drive them; the funnel tools (features/agents/app-tools.ts) call this instead. Only requests
 * carrying a valid agent pass reach it, and saving runs the editors' own server actions, so the
 * checks, validation, sanitizing and audit log are the same as for a person.
 */

type Params = { params: Promise<{ slug: string; funnelId: string }> };

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404 });

export async function GET(_request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { slug, funnelId } = await params;
  const access = await funnelsAccess(slug, "funnels.read", funnelId);
  if (access.kind !== "ok") return NextResponse.json({ error: access.kind === "denied" ? access.title : "Not found." }, { status: 403 });
  const { ctx, canWrite } = access;
  const loaded = await loadFunnelForBrand(ctx.resolved.id, ctx.brand.id, funnelId);
  if (!loaded) return notFound();
  const { funnel, days, navItems } = loaded;
  const db = tenantDb(ctx.resolved.id);
  const [themes, forms, smsForms] = await Promise.all([
    db.formTheme.findMany({ where: { brandId: ctx.brand.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.form.findMany({ where: { brandId: ctx.brand.id, deletedAt: null, status: "OPEN" }, orderBy: { title: "asc" }, select: { slug: true, title: true } }),
    listSmsForms(ctx.resolved.id, funnel.id),
  ]);
  const links = await funnelLinks({ organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, requestHost: ctx.request.host, funnel });
  return NextResponse.json({
    funnel: { id: funnel.id, name: funnel.name, slug: funnel.slug, type: funnel.siteType, status: funnel.status, can_edit: canWrite },
    // Signed preview links (no sign-in needed, view only, expire in about a week): open them in a browser to see or
    // screenshot the draft. draft=1 also shows unsaved Design / Home / Offer drafts.
    preview_links: {
      main: links.preview("", { draft: "1" }),
      modules: days.map((day) => ({ position: day.position, title: day.title, url: links.preview(`/day-${day.position}`, { draft: "1" }) })),
    },
    design: {
      design: funnelDesign(funnel),
      logoAssetId: funnel.logoAssetId,
      logoUrl: funnel.logoUrl,
      companyName: funnel.companyName,
      privacyUrl: funnel.privacyUrl,
      termsUrl: funnel.termsUrl,
      footerHtml: funnel.footerHtml,
      formThemeId: funnel.formThemeId,
    },
    home: { blocks: normalizeBlocks(funnel.homeBlocks), shell: funnel.homeShell, title: funnel.homeTitle },
    offer: { blocks: normalizeBlocks(funnel.offerBlocks) },
    choices: {
      form_themes: themes,
      forms: forms.map((form) => ({ formSlug: form.slug, title: form.title })),
      sms_forms: smsForms.map((form) => ({ smsFormId: form.id, name: form.name })),
      module_targets: days.map((day) => ({ target: `module:${day.position}`, title: day.title })),
      // design.page.font (body) and design.page.headingFont (null = same as body) take one of these keys.
      fonts: FONT_KEYS.map((key) => ({ key, label: FONTS[key].label })),
      // Every allowed value of the design's and blocks' option fields (anything else falls back to the default).
      design_options: {
        "header.gradientDir": GRADIENT_DIRS,
        "header.imageFit": IMAGE_FITS,
        "header.imagePos": IMAGE_POSITIONS,
        "header.width": HEADER_WIDTHS,
        "header.logoAlign": ALIGNS,
        "header.logoLink": LOGO_LINKS,
        "page.buttonStyle": BUTTON_STYLES,
        "page.buttonSize": DESIGN_BUTTON_SIZES,
        "page.titlePlacement": TITLE_PLACEMENTS,
        "nav.thumbStyle": THUMB_STYLES,
        "nav.activeStyle": ACTIVE_STYLES,
        "nav.lockedStyle": LOCKED_STYLES,
        "nav.fade": NAV_FADES,
        "countdown.size": COUNTDOWN_SIZES,
        "countdown.labelFont": LABEL_FONTS,
      },
      block_options: {
        "style.padding": BLOCK_PADDINGS,
        "style.width": BLOCK_WIDTHS,
        "style.align": BLOCK_ALIGNS,
        "style.gradient": BLOCK_GRADIENTS,
        "style.radialAt": RADIAL_POSITIONS,
        tone: TONES,
        "button.size": BUTTON_SIZES,
        "hosts.photoShape": PHOTO_SHAPES,
        "pricing.featureStyle": ["bullets", "checks"],
        "pricing.headAlign": ["left", "center"],
        "pricing.wasStyle": ["muted", "highlight"],
        "pricing.imagePlace": ["top", "below-price"],
        "pricing.phoneHead": ["row", "full"],
        "bonuses.items.side": ["auto", "left", "right"],
        "episodes.lockedButtonStyle": ["same", "outline"],
      },
      page_targets: navItems.filter((item) => item.kind === "page").map((item) => ({ target: `page:${item.slug}`, title: item.title || item.label || item.slug })),
    },
    blocks: BLOCK_TYPES.map((type) => ({ type, ...BLOCK_INFO[type], fields: BLOCK_DEFAULTS[type] })),
  });
}

async function handlePut(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { funnelId } = await params;
  const body = (await request.json().catch(() => null)) as { part?: unknown; data?: unknown } | null;
  const part = body?.part;
  const result =
    part === "design" ? await saveDesign(funnelId, body?.data) : part === "home" ? await saveHomePage(funnelId, body?.data) : part === "offer" ? await saveOfferSection(funnelId, body?.data) : { ok: false as const, error: 'part must be "design", "home" or "offer".' };
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

/** Add an image from a public https address or uploaded bytes (base64), for the logo, design backgrounds and blocks. */
async function handlePost(request: Request, { params }: Params) {
  if (!(await readAgentPassFromRequest())) return notFound();
  const { funnelId } = await params;
  const body = (await request.json().catch(() => null)) as { image_url?: unknown; image_base64?: unknown; filename?: unknown; kind?: unknown } | null;
  if (!body) return NextResponse.json({ ok: false, error: "The upload could not be read (it must be JSON, and under 60 MB)." }, { status: 400 });
  const inline = typeof body.image_base64 === "string" && body.image_base64.trim() ? body.image_base64 : typeof body.image_url === "string" && /^data:image\//i.test(body.image_url) ? body.image_url : "";
  let image;
  try {
    image = inline ? decodeInlineImage(inline, typeof body.filename === "string" ? body.filename : "image", 3) : await fetchRemoteImage(String(body.image_url ?? ""), 10);
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Could not fetch that image." }, { status: 400 });
  }
  const form = new FormData();
  form.set("funnelId", funnelId);
  form.set("kind", typeof body?.kind === "string" ? body.kind : "block");
  form.set("file", new File([image.data], image.filename, { type: image.mime }));
  const result = await uploadFunnelImage(form);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

export const PUT = withBufferedBody(handlePut);
export const POST = withBufferedBody(handlePost);
