import { tenantDb, type Prisma } from "@pubcommand/db";
import { matchPublication, publicationPromptContext } from "../../../../../modules/pubsetup/brain";
import { resolveBranding, type ResolvedBranding } from "../../../../../modules/pubsetup/branding";
import { asPairs, type Pair } from "../../../../../modules/pubsetup/fields";
import { parseSchedules, type PublishingSchedules } from "../../../../../modules/editorial/schedule";
import type { LogoSlots } from "../../../../../modules/pubsetup/logos";
import { sortLegacyLogos } from "./logo-tone";
import { typeLabel as typeName } from "../publication-types/core";
import { loadPublicationTypes, typesOfSetupRecords } from "../publication-types/store";

/**
 * The read API every app uses for publications, editors and branding. Publication Setup
 * owns this data; other apps (Wiki, Testimonials, Packager, Funnels, Mini-Blog, Promo
 * Analyzer...) read it here and never write it. No permission check: callers check their
 * own app's permission first. Binary images are never loaded here; use getImage().
 */

export type PublicationCategory = { id: string; name: string; sortOrder: number };

export type PublicationEditorRef = { id: string; name: string; slug: string; role: string; title: string | null };

export type Publication = {
  id: string;
  brandId: string;
  code: string;
  slug: string;
  name: string;
  dedicatedCode: string | null;
  tagline: string | null;
  /** The old Type (no longer edited). */
  pubType: string | null;
  /** The old Tier: no longer edited (Pub type replaced it). Only places a publication with no Publications type. */
  tier: string | null;
  /** Its Pub type: the key of its Publications record's type (front_end, back_end, pro, free…). Null: none. */
  publicationType: string | null;
  /** That type's name (Front-end, Free…). Null: none. */
  typeLabel: string | null;
  /** The publishing schedule's plain word ("Weekdays", "Weekly"…); the old free text before a schedule is set. */
  frequency: string | null;
  /** How often it sends: one publishing schedule per category (Issue, Update, Livestream). Null: none set yet. */
  schedules: PublishingSchedules;
  /** The usual writer (a Publication Setup editor), pre-filled in the Editorial planner. */
  scheduleWriterId: string | null;
  /** "active" | "launching" | "paused" | "retired" */
  status: string;
  /** YYYY-MM-DD */
  launchDate: string | null;
  description: string | null;
  longDescription: string | null;
  positioning: string | null;
  audience: string | null;
  deliverables: string[];
  /** Retail pricing as people typed it ("$7,500/yr"). */
  retailPrice: string | null;
  lifetimePrice: string | null;
  salePrice: string | null;
  pricingNotes: string | null;
  otherRetailPrice: string | null;
  /** The retail order form support agents share. */
  orderFormUrl: string | null;
  /** "draft" | "confirmed": support agents quote retail prices only once confirmed. */
  priceStatus: string;
  offers: { label: string; price: string; term: string }[];
  websiteUrl: string | null;
  signupUrl: string | null;
  archiveUrl: string | null;
  sampleIssues: { title: string; url: string }[];
  /** Questions and answers for the public website. */
  faq: { question: string; answer: string }[];
  /** The brand's category this publication is filed under (Publication Setup → Categories). */
  categoryId: string | null;
  category: PublicationCategory | null;
  voiceNotes: string | null;
  complianceNotes: string | null;
  /** Calendar chip color. */
  color: string;
  /** Either logo slot is filled. Pick one with logoFor(pub, background). */
  hasLogo: boolean;
  /** Logo slots by background: light = for light backgrounds (dark artwork). */
  logos: LogoSlots;
  hasCover: boolean;
  /** False when retired or archived; pickers should hide it. */
  active: boolean;
  archived: boolean;
  sortOrder: number;
  editors: PublicationEditorRef[];
  updatedAt: Date;
};

export type EditorPublicationRef = { id: string; code: string; name: string; role: string };

export type Editor = {
  id: string;
  brandId: string;
  name: string;
  slug: string;
  title: string | null;
  /** "active" | "inactive" */
  status: string;
  shortBio: string | null;
  longBio: string | null;
  credentials: string | null;
  trackRecord: string | null;
  specialties: string[];
  socialLinks: { label: string; url: string }[];
  voiceNotes: string | null;
  /** Internal contact. Never show it on public or wiki pages. */
  email: string | null;
  hasPhoto: boolean;
  archived: boolean;
  sortOrder: number;
  publications: EditorPublicationRef[];
  updatedAt: Date;
};

export type Branding = ResolvedBranding & { brandId: string; publicationId: string | null; /** Cache key for brand logo URLs. */ brandVersion: number | null };

/** "pub-logo" / "brand-logo" are the light-background slots, "-dark" the dark-background ones. Headers are legacy (email branding was removed). */
export type ImageKind = "pub-logo" | "pub-logo-dark" | "pub-cover" | "pub-header" | "editor-photo" | "brand-logo" | "brand-logo-dark" | "brand-header";

const PUB_SELECT = {
  id: true,
  brandId: true,
  code: true,
  slug: true,
  name: true,
  dedicatedCode: true,
  tagline: true,
  pubType: true,
  tier: true,
  frequency: true,
  publishingSchedule: true,
  scheduleWriterId: true,
  status: true,
  launchDate: true,
  description: true,
  longDescription: true,
  positioning: true,
  audience: true,
  deliverables: true,
  retailPrice: true,
  lifetimePrice: true,
  salePrice: true,
  pricingNotes: true,
  otherRetailPrice: true,
  orderFormUrl: true,
  priceStatus: true,
  offers: true,
  websiteUrl: true,
  signupUrl: true,
  archiveUrl: true,
  sampleIssues: true,
  faq: true,
  categoryId: true,
  category: { select: { id: true, name: true, sortOrder: true } },
  voiceNotes: true,
  complianceNotes: true,
  color: true,
  logoMime: true,
  logoOnDarkMime: true,
  coverMime: true,
  active: true,
  deletedAt: true,
  sortOrder: true,
  updatedAt: true,
  editorLinks: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { role: true, editor: { select: { id: true, name: true, slug: true, title: true, deletedAt: true } } },
  },
} satisfies Prisma.CalendarPublicationSelect;

const EDITOR_SELECT = {
  id: true,
  brandId: true,
  name: true,
  slug: true,
  title: true,
  status: true,
  shortBio: true,
  longBio: true,
  credentials: true,
  trackRecord: true,
  specialties: true,
  socialLinks: true,
  voiceNotes: true,
  email: true,
  photoMime: true,
  deletedAt: true,
  sortOrder: true,
  updatedAt: true,
  publicationLinks: {
    orderBy: { createdAt: "asc" },
    select: { role: true, publication: { select: { id: true, code: true, name: true, deletedAt: true, sortOrder: true } } },
  },
} satisfies Prisma.PubEditorSelect;

type PubRow = {
  id: string;
  brandId: string;
  code: string;
  slug: string | null;
  name: string;
  dedicatedCode: string | null;
  tagline: string | null;
  pubType: string | null;
  tier: string | null;
  frequency: string | null;
  publishingSchedule: unknown;
  scheduleWriterId: string | null;
  status: string;
  launchDate: Date | null;
  description: string | null;
  longDescription: string | null;
  positioning: string | null;
  audience: string | null;
  deliverables: string[];
  retailPrice: string | null;
  lifetimePrice: string | null;
  salePrice: string | null;
  pricingNotes: string | null;
  otherRetailPrice: string | null;
  /** The retail order form support agents share. */
  orderFormUrl: string | null;
  /** "draft" | "confirmed": support agents quote retail prices only once confirmed. */
  priceStatus: string;
  offers: unknown;
  websiteUrl: string | null;
  signupUrl: string | null;
  archiveUrl: string | null;
  sampleIssues: unknown;
  faq: unknown;
  categoryId: string | null;
  category: PublicationCategory | null;
  voiceNotes: string | null;
  complianceNotes: string | null;
  color: string;
  logoMime: string | null;
  logoOnDarkMime: string | null;
  coverMime: string | null;
  active: boolean;
  deletedAt: Date | null;
  sortOrder: number;
  updatedAt: Date;
  editorLinks: { role: string; editor: { id: string; name: string; slug: string; title: string | null; deletedAt: Date | null } }[];
};

function pick<K extends string>(rows: Pair[], keys: readonly K[]): Record<K, string>[] {
  return rows.map((row) => Object.fromEntries(keys.map((k) => [k, row[k] ?? ""])) as Record<K, string>);
}

function toPublication(row: PubRow): Omit<Publication, "publicationType" | "typeLabel"> {
  const { logoMime, logoOnDarkMime, coverMime, deletedAt, editorLinks, launchDate, offers, sampleIssues, faq, slug, publishingSchedule, ...rest } = row;
  return {
    ...rest,
    schedules: parseSchedules(publishingSchedule),
    slug: slug ?? row.code.toLowerCase(),
    launchDate: launchDate ? launchDate.toISOString().slice(0, 10) : null,
    offers: pick(asPairs(offers), ["label", "price", "term"] as const),
    sampleIssues: pick(asPairs(sampleIssues), ["title", "url"] as const),
    faq: pick(asPairs(faq), ["question", "answer"] as const).filter((row) => row.question && row.answer),
    hasLogo: Boolean(logoMime || logoOnDarkMime),
    logos: { light: Boolean(logoMime), dark: Boolean(logoOnDarkMime) },
    hasCover: Boolean(coverMime),
    archived: Boolean(deletedAt),
    active: row.active && !deletedAt,
    editors: editorLinks.filter((l) => !l.editor.deletedAt).map((l) => ({ id: l.editor.id, name: l.editor.name, slug: l.editor.slug, title: l.editor.title, role: l.role })),
  };
}

type EditorRow = {
  id: string;
  brandId: string;
  name: string;
  slug: string;
  title: string | null;
  status: string;
  shortBio: string | null;
  longBio: string | null;
  credentials: string | null;
  trackRecord: string | null;
  specialties: string[];
  socialLinks: unknown;
  voiceNotes: string | null;
  email: string | null;
  photoMime: string | null;
  deletedAt: Date | null;
  sortOrder: number;
  updatedAt: Date;
  publicationLinks: { role: string; publication: { id: string; code: string; name: string; deletedAt: Date | null; sortOrder: number } }[];
};

function toEditor(row: EditorRow): Editor {
  const { photoMime, deletedAt, publicationLinks, socialLinks, ...rest } = row;
  return {
    ...rest,
    socialLinks: pick(asPairs(socialLinks), ["label", "url"] as const),
    hasPhoto: Boolean(photoMime),
    archived: Boolean(deletedAt),
    publications: publicationLinks
      .filter((l) => !l.publication.deletedAt)
      .sort((a, b) => a.publication.sortOrder - b.publication.sortOrder)
      .map((l) => ({ id: l.publication.id, code: l.publication.code, name: l.publication.name, role: l.role })),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A brand's publications, in display order. Archived ones only when asked; retired ones are included (status says so). */
export async function getPublications(organizationId: string, brandId: string, options: { includeArchived?: boolean; activeOnly?: boolean } = {}): Promise<Publication[]> {
  await sortLegacyLogos(organizationId, brandId);
  const rows = await tenantDb(organizationId).calendarPublication.findMany({
    where: { brandId, ...(options.includeArchived ? {} : { deletedAt: null }), ...(options.activeOnly ? { active: true } : {}) },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: PUB_SELECT,
  });
  return withTypes(rows.map(toPublication));
}

/** Each publication's Pub type, read from its Publications record (never stored in Publication Setup). */
async function withTypes(pubs: Omit<Publication, "publicationType" | "typeLabel">[]): Promise<Publication[]> {
  if (!pubs.length) return [];
  const [byRecord, types] = await Promise.all([typesOfSetupRecords(pubs.map((p) => p.id)).catch(() => new Map<string, string>()), loadPublicationTypes()]);
  return pubs.map((p) => {
    const key = byRecord.get(p.id) ?? null;
    return { ...p, publicationType: key, typeLabel: key ? typeName(types, key) : null };
  });
}

/** A brand's publication categories, in display order (sortOrder, then name). */
export async function getCategories(organizationId: string, brandId: string): Promise<PublicationCategory[]> {
  const rows = await tenantDb(organizationId).pubCategory.findMany({ where: { brandId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, sortOrder: true } });
  return rows;
}

/** One publication by id, slug or code (archived included, so old links still resolve). */
export async function getPublication(organizationId: string, brandId: string, ref: string): Promise<Publication | null> {
  const value = ref.trim();
  if (!value) return null;
  await sortLegacyLogos(organizationId, brandId);
  const or = [
    ...(UUID.test(value) ? [{ id: value }] : []),
    { slug: value.toLowerCase() },
    { code: value.toUpperCase() },
  ];
  const row = await tenantDb(organizationId).calendarPublication.findFirst({ where: { brandId, OR: or }, select: PUB_SELECT });
  return row ? (await withTypes([toPublication(row)]))[0]! : null;
}

/** A brand's editors, in display order. */
export async function getEditors(organizationId: string, brandId: string, options: { includeArchived?: boolean; activeOnly?: boolean } = {}): Promise<Editor[]> {
  const rows = await tenantDb(organizationId).pubEditor.findMany({
    where: { brandId, ...(options.includeArchived ? {} : { deletedAt: null }), ...(options.activeOnly ? { status: "active" } : {}) },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: EDITOR_SELECT,
  });
  return rows.map(toEditor);
}

/** One editor by id or slug. */
export async function getEditor(organizationId: string, brandId: string, ref: string): Promise<Editor | null> {
  const value = ref.trim();
  if (!value) return null;
  const row = await tenantDb(organizationId).pubEditor.findFirst({
    where: { brandId, OR: [...(UUID.test(value) ? [{ id: value }] : []), { slug: value.toLowerCase() }] },
    select: EDITOR_SELECT,
  });
  return row ? toEditor(row) : null;
}

const BRANDING_SELECT = {
  primaryColor: true,
  accentColor: true,
  textColor: true,
  backgroundColor: true,
  headingFont: true,
  bodyFont: true,
  tagline: true,
  logoMime: true,
  logoOnDarkMime: true,
} as const;

function slots(row: { logoMime: string | null; logoOnDarkMime: string | null } | null): LogoSlots | undefined {
  return row ? { light: Boolean(row.logoMime), dark: Boolean(row.logoOnDarkMime) } : undefined;
}

/** The brand-level defaults alone (what a publication inherits). */
export async function getBrandBranding(organizationId: string, brandId: string): Promise<Branding> {
  const db = tenantDb(organizationId);
  await sortLegacyLogos(organizationId, brandId);
  const [brand, defaults] = await Promise.all([
    db.brand.findFirst({ where: { id: brandId }, select: { name: true } }),
    db.pubBrandBranding.findFirst({ where: { brandId }, select: { ...BRANDING_SELECT, updatedAt: true } }),
  ]);
  const resolved = resolveBranding(null, defaults ? { ...defaults, logos: slots(defaults) } : null, brand?.name ?? "");
  return { ...resolved, brandId, publicationId: null, brandVersion: defaults?.updatedAt.getTime() ?? null };
}

/** A publication's branding with brand defaults filled in (each value says where it came from). */
export async function getBranding(organizationId: string, publicationId: string): Promise<Branding | null> {
  if (!UUID.test(publicationId)) return null;
  const db = tenantDb(organizationId);
  const found = await db.calendarPublication.findFirst({ where: { id: publicationId }, select: { brandId: true } });
  if (!found) return null;
  await sortLegacyLogos(organizationId, found.brandId);
  const pub = await db.calendarPublication.findFirst({ where: { id: publicationId }, select: { ...BRANDING_SELECT, brandId: true } });
  if (!pub) return null;
  const [brand, defaults] = await Promise.all([
    db.brand.findFirst({ where: { id: pub.brandId }, select: { name: true } }),
    db.pubBrandBranding.findFirst({ where: { brandId: pub.brandId }, select: { ...BRANDING_SELECT, updatedAt: true } }),
  ]);
  const resolved = resolveBranding({ ...pub, logos: slots(pub) }, defaults ? { ...defaults, logos: slots(defaults) } : null, brand?.name ?? "");
  return { ...resolved, brandId: pub.brandId, publicationId, brandVersion: defaults?.updatedAt.getTime() ?? null };
}

/**
 * The bytes of one image, for an app to serve from its own route. id is the publication,
 * editor or brand id; pass brandId to keep it inside one brand. Serve with nosniff and a sandbox CSP (SVG may be uploaded).
 */
export async function getImage(organizationId: string, kind: ImageKind, id: string, brandId?: string): Promise<{ data: Uint8Array; mime: string; filename: string } | null> {
  if (!UUID.test(id)) return null;
  if (brandId && kind.startsWith("brand-") && id !== brandId) return null;
  const scope = brandId ? { brandId } : {};
  const db = tenantDb(organizationId);
  const out = (data: Uint8Array | null, mime: string | null, filename: string | null) => (data && mime ? { data, mime, filename: filename ?? "image" } : null);
  switch (kind) {
    case "pub-logo": {
      const r = await db.calendarPublication.findFirst({ where: { id, ...scope }, select: { logoData: true, logoMime: true, logoFilename: true } });
      return r ? out(r.logoData, r.logoMime, r.logoFilename) : null;
    }
    case "pub-logo-dark": {
      const r = await db.calendarPublication.findFirst({ where: { id, ...scope }, select: { logoOnDarkData: true, logoOnDarkMime: true, logoOnDarkFilename: true } });
      return r ? out(r.logoOnDarkData, r.logoOnDarkMime, r.logoOnDarkFilename) : null;
    }
    case "pub-cover": {
      const r = await db.calendarPublication.findFirst({ where: { id, ...scope }, select: { coverData: true, coverMime: true, coverFilename: true } });
      return r ? out(r.coverData, r.coverMime, r.coverFilename) : null;
    }
    case "pub-header": {
      const r = await db.calendarPublication.findFirst({ where: { id, ...scope }, select: { emailHeaderData: true, emailHeaderMime: true, emailHeaderFilename: true } });
      return r ? out(r.emailHeaderData, r.emailHeaderMime, r.emailHeaderFilename) : null;
    }
    case "editor-photo": {
      const r = await db.pubEditor.findFirst({ where: { id, ...scope }, select: { photoData: true, photoMime: true, photoFilename: true } });
      return r ? out(r.photoData, r.photoMime, r.photoFilename) : null;
    }
    case "brand-logo": {
      const r = await db.pubBrandBranding.findFirst({ where: { brandId: id }, select: { logoData: true, logoMime: true, logoFilename: true } });
      return r ? out(r.logoData, r.logoMime, r.logoFilename) : null;
    }
    case "brand-logo-dark": {
      const r = await db.pubBrandBranding.findFirst({ where: { brandId: id }, select: { logoOnDarkData: true, logoOnDarkMime: true, logoOnDarkFilename: true } });
      return r ? out(r.logoOnDarkData, r.logoOnDarkMime, r.logoOnDarkFilename) : null;
    }
    case "brand-header": {
      const r = await db.pubBrandBranding.findFirst({ where: { brandId: id }, select: { emailHeaderData: true, emailHeaderMime: true, emailHeaderFilename: true } });
      return r ? out(r.emailHeaderData, r.emailHeaderMime, r.emailHeaderFilename) : null;
    }
  }
}

/**
 * The brand an image belongs to (brand images: the brand itself; publication images: the
 * publication's brand; editor photos: the editor's brand), or null when it does not exist.
 * Image routes check this against the brands the person may see, so a logo shows on any of
 * their brands' pages, not only the brand picked in the switcher.
 */
export async function imageBrandId(organizationId: string, kind: ImageKind, id: string): Promise<string | null> {
  if (!UUID.test(id)) return null;
  const db = tenantDb(organizationId);
  if (kind.startsWith("brand-")) return (await db.brand.findFirst({ where: { id }, select: { id: true } }))?.id ?? null;
  if (kind === "editor-photo") return (await db.pubEditor.findFirst({ where: { id }, select: { brandId: true } }))?.brandId ?? null;
  return (await db.calendarPublication.findFirst({ where: { id }, select: { brandId: true } }))?.brandId ?? null;
}

/** The brands a person may see in an organization: their membership's brand, else every brand. */
export function visibleBrandIds(ctx: { subject: { membershipBrandId: string | null }; brands: { id: string }[] }): string[] {
  const all = ctx.brands.map((brand) => brand.id);
  return ctx.subject.membershipBrandId ? all.filter((id) => id === ctx.subject.membershipBrandId) : all;
}

/** The publication a promo belongs to, from its free-text product (code, slug or name). */
export async function findPublicationForProduct(organizationId: string, brandId: string, product: string | null | undefined): Promise<Publication | null> {
  if (!product?.trim()) return null;
  return matchPublication(product, await getPublications(organizationId, brandId));
}

/** A prompt block (positioning, audience, voice, editors, compliance) for AI drafts, or "" when the promo has no publication. */
export async function publicationPromptBlock(organizationId: string, brandId: string, product: string | null | undefined): Promise<string> {
  const pub = await findPublicationForProduct(organizationId, brandId, product);
  if (!pub) return "";
  const editors = pub.editors.length
    ? await tenantDb(organizationId).pubEditor.findMany({ where: { id: { in: pub.editors.map((e) => e.id) } }, select: { id: true, voiceNotes: true } })
    : [];
  const voice = new Map(editors.map((e) => [e.id, e.voiceNotes]));
  return publicationPromptContext({ ...pub, editors: pub.editors.map((e) => ({ name: e.name, role: e.role, voiceNotes: voice.get(e.id) ?? null })) });
}

/** Names for pickers in other apps (e.g. Promo Analyzer's publisher/product/guru fields). */
export async function getPickerOptions(organizationId: string, brandId: string): Promise<{ publications: { code: string; name: string }[]; editors: string[] }> {
  const [pubs, editors] = await Promise.all([
    tenantDb(organizationId).calendarPublication.findMany({ where: { brandId, deletedAt: null, active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { code: true, name: true } }),
    tenantDb(organizationId).pubEditor.findMany({ where: { brandId, deletedAt: null, status: "active" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
  ]);
  return { publications: pubs, editors: editors.map((e) => e.name) };
}
