/**
 * The Calendar's own promos (calendar_promos). Pure rules: field lists, the launch event a
 * promo makes, and the activity entries a save writes. No database access here.
 */
import { isDay } from "./dates";

export const PROMO_TYPES = ["Front-end", "Mid-tier", "Back-end", "Renewal"] as const;
export const PROMO_FORMATS = ["VSL", "Live webinar (hotlist build)", "Open house", "VSL + watch party", "Live demo / pitch deck", "Text", "Other"] as const;

/** Stages where a promo is not (or no longer) a real, scheduled launch. */
const NOT_SCHEDULED = ["idea", "tabled", "cancelled", "canceled", "complete"];

/** A promo gets a launch event only when it is real and scheduled and has a date. */
export function promoIsSchedulable(stage: string | null | undefined): boolean {
  return !NOT_SCHEDULED.includes((stage ?? "").trim().toLowerCase());
}

/** The calendar date for a promo's launch event: its launch date, else its targeted date. */
export function launchDay(p: { launchDate: string | null; targetedDate: string | null }): string | null {
  return (isDay(p.launchDate) ? p.launchDate : null) ?? (isDay(p.targetedDate) ? p.targetedDate : null);
}

/** Event format for a promo format, so the launch event reads right on the calendar. */
export function launchFormat(format: string | null | undefined): string | null {
  const f = (format ?? "").toLowerCase();
  if (f.includes("open house")) return "Open house";
  if (f.includes("watch")) return "Watch party";
  if (f.includes("demo") || f.includes("pitch")) return "Demo";
  if (f.includes("webinar") || f.includes("hotlist")) return "Webinar";
  if (f.includes("vsl")) return "Video drop";
  return null;
}

export type LaunchPlan =
  | { action: "none" }
  | { action: "create"; name: string; eventDate: string; format: string | null; offer: string | null; hosts: string[] }
  | { action: "update"; name: string; eventDate: string };

/**
 * What to do with a promo's launch event after a save. A launch event is created once (never
 * re-created after someone deletes it); while it exists, its name and date follow the promo.
 */
export function planLaunchEvent(
  p: { name: string; stage: string; format: string | null; product: string | null; gurus: string[]; launchDate: string | null; targetedDate: string | null; launchEventCreated: boolean },
  existingEvent: { live: boolean } | null,
): LaunchPlan {
  const day = launchDay(p);
  if (!day) return { action: "none" };
  if (!p.launchEventCreated) {
    if (!promoIsSchedulable(p.stage)) return { action: "none" };
    return { action: "create", name: p.name, eventDate: day, format: launchFormat(p.format), offer: p.product, hosts: p.gurus.slice(0, 10) };
  }
  if (existingEvent?.live) return { action: "update", name: p.name, eventDate: day };
  return { action: "none" };
}

export type PromoSnapshot = {
  name: string;
  stage: string;
  promoType: string | null;
  format: string | null;
  product: string | null;
  writers: string[];
  gurus: string[];
  launchDate: string | null;
  launchEstimated: boolean;
  targetedDate: string | null;
};

export type ActivityEntry = { kind: "stage" | "launchDate" | "targetedDate" | "field"; field: string; fromValue: string | null; toValue: string | null };

const TRACKED: { key: keyof PromoSnapshot; label: string; kind: ActivityEntry["kind"] }[] = [
  { key: "stage", label: "Stage", kind: "stage" },
  { key: "launchDate", label: "Launch date", kind: "launchDate" },
  { key: "targetedDate", label: "Targeted date", kind: "targetedDate" },
  { key: "name", label: "Name", kind: "field" },
  { key: "promoType", label: "Type", kind: "field" },
  { key: "format", label: "Format", kind: "field" },
  { key: "product", label: "Publication", kind: "field" },
  { key: "writers", label: "Copywriters", kind: "field" },
  { key: "gurus", label: "Editors", kind: "field" },
];

function show(value: PromoSnapshot[keyof PromoSnapshot]): string {
  if (Array.isArray(value)) return value.join(", ");
  if (value == null || typeof value === "boolean") return "";
  return String(value);
}

/** Activity entries for the tracked fields that changed between two snapshots. */
export function promoChanges(before: PromoSnapshot, after: PromoSnapshot): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const t of TRACKED) {
    const from = show(before[t.key]);
    const to = show(after[t.key]);
    if (from !== to) out.push({ kind: t.kind, field: t.label, fromValue: from || null, toValue: to || null });
  }
  return out;
}

/** Names typed as "a, b" or one per line → a clean, de-duplicated list. */
export function nameList(raw: string, max = 10): string[] {
  return [...new Set(raw.split(/[,\n]/).map((v) => v.replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean))].slice(0, max);
}

/** A calendar promo's Publication Setup links, as loaded with the row. */
export type PromoLinks = {
  product: string | null;
  gurus: string[];
  publication: { id: string; code: string; name: string } | null;
  editorLinks: { sortOrder: number; editor: { id: string; name: string } }[];
};

/**
 * The publication code and editor names a promo shows, read through its links: the linked
 * record's code and the linked editors' names (Publication Setup owns them), then any legacy
 * text that matched no record (product when unlinked, the names left in gurus).
 */
export function resolvePromoLinks(p: PromoLinks): {
  product: string | null;
  publicationName: string | null;
  publicationLinked: boolean;
  editors: { id: string; name: string }[];
  legacyGurus: string[];
  gurus: string[];
} {
  const editors = [...p.editorLinks].sort((a, b) => a.sortOrder - b.sortOrder || a.editor.name.localeCompare(b.editor.name)).map((l) => ({ id: l.editor.id, name: l.editor.name }));
  const legacyGurus = p.gurus.filter((g) => g.trim());
  return {
    product: p.publication ? p.publication.code : p.product?.trim() || null,
    publicationName: p.publication?.name ?? null,
    publicationLinked: Boolean(p.publication),
    editors,
    legacyGurus,
    gurus: [...editors.map((e) => e.name), ...legacyGurus],
  };
}

/** The form value that keeps a promo's unlinked (legacy) publication text. */
export const KEEP_LEGACY_PUBLICATION = "legacy";

/**
 * What a promo form's publication and editor pickers save. Only ids from the brand's pickers
 * (or ones the promo already has) are accepted; legacy text is kept only when it is ticked and
 * the promo already had it. `product` is the cache of the linked record's code.
 */
export function pickPromoLinks(
  input: { publication: string; editorIds: string[]; keepLegacyGurus: string[] },
  picks: { publications: { id: string; code: string; name: string }[]; editors: { id: string; name: string }[] },
  current: { publication: { id: string; code: string; name: string } | null; product: string | null; editors: { id: string; name: string }[]; legacyGurus: string[] } | null,
): { calendarPublicationId: string | null; product: string | null; publicationName: string | null; editorIds: string[]; editorNames: string[]; legacyGurus: string[] } {
  const choice = input.publication.trim();
  const pubs = current?.publication ? [...picks.publications, current.publication] : picks.publications;
  const pub = choice ? (pubs.find((p) => p.id === choice) ?? null) : null;
  const keepLegacy = choice === KEEP_LEGACY_PUBLICATION && !current?.publication && current?.product ? current.product : null;
  const editors = [...picks.editors, ...(current?.editors ?? [])];
  const chosen: { id: string; name: string }[] = [];
  for (const id of input.editorIds) {
    const editor = editors.find((e) => e.id === id);
    if (editor && !chosen.some((c) => c.id === id)) chosen.push(editor);
  }
  const legacy = [...new Set(input.keepLegacyGurus.filter((g) => current?.legacyGurus.includes(g)))];
  return {
    calendarPublicationId: pub?.id ?? null,
    product: pub?.code ?? keepLegacy,
    publicationName: pub?.name ?? null,
    editorIds: chosen.slice(0, 20).map((e) => e.id),
    editorNames: chosen.slice(0, 20).map((e) => e.name),
    legacyGurus: legacy.slice(0, 20),
  };
}
