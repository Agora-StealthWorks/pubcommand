/**
 * Funnel order: how publication lists are grouped and sorted (wiki and Publication Setup).
 * One rule, here, unit tested in groups.test.ts.
 *
 * 0. With the site-wide publication types list (Console → Admin Settings → Publication types): a publication whose
 *    Publications registry type is a type other than Front-end / Back-end (Pro…) goes in that type's own section.
 *    A publication the rules below would put in Other takes Front-end / Back-end from its registry type.
 * 1. Type "Text letter (SMS)" or "Alert service" → Text letters & alerts.
 * 2. Type "Free newsletter" or tier "Free" (old name "Free / lead gen") → Free newsletters.
 * 3. Otherwise the tier decides. No tier (or an unknown one) → Other.
 * Within a group: sortOrder, then name.
 *
 * Sections follow the funnel order below. A publication type's own section comes right after the section of the
 * Front-end / Back-end type before it in the types list (Pro, listed after Back-end, comes right after Back-end);
 * Front-end and Back-end sections take the types' names.
 */

export const FUNNEL_GROUPS = [
  { key: "free", label: "Free newsletters" },
  { key: "text", label: "Text letters & alerts" },
  { key: "front", label: "Front-end" },
  { key: "mid", label: "Mid-tier" },
  { key: "back", label: "Back-end" },
  { key: "high", label: "High-ticket" },
  { key: "lifetime", label: "Lifetime / bundles" },
  { key: "bonus", label: "Bonus / complimentary" },
  { key: "other", label: "Other" },
] as const;

export type FunnelGroupKey = (typeof FUNNEL_GROUPS)[number]["key"];

const TEXT_TYPES = new Set(["text letter (sms)", "alert service"]);
const TIER_GROUP: Record<string, FunnelGroupKey> = {
  free: "free",
  // Old name, until every stored row is renamed (migration 20261122150000).
  "free / lead gen": "free",
  "front-end": "front",
  "mid-tier": "mid",
  "back-end": "back",
  "high-ticket": "high",
  lifetime: "lifetime",
  "bonus / complimentary": "bonus",
};

/** The registry's two funnel types and the sections they match. */
const TYPE_GROUP = new Map<string, FunnelGroupKey>([["front_end", "front"], ["back_end", "back"]]);

export type FunnelSortable = {
  name: string;
  sortOrder?: number | null;
  pubType?: string | null;
  tier?: string | null;
  /** Its Publications registry publication type key (front_end, back_end, pro…), when it has a registry record. */
  publicationType?: string | null;
};

/** A publication type from the site-wide list, in list order: key and name. */
export type SectionType = { key: string; label: string };

export function funnelGroup(pub: Pick<FunnelSortable, "pubType" | "tier">): FunnelGroupKey {
  const type = (pub.pubType ?? "").trim().toLowerCase();
  if (TEXT_TYPES.has(type)) return "text";
  if (type === "free newsletter") return "free";
  return TIER_GROUP[(pub.tier ?? "").trim().toLowerCase()] ?? "other";
}

/** The section key of a publication: `type:<key>` for its own publication type section, else a funnel group. */
export function sectionOf(pub: Pick<FunnelSortable, "pubType" | "tier" | "publicationType">, types: readonly SectionType[] = []): string {
  const key = pub.publicationType ?? "";
  if (key && !TYPE_GROUP.has(key) && types.some((t) => t.key === key)) return `type:${key}`;
  const group = funnelGroup(pub);
  // No tier that places it (Other): Front-end / Back-end from its registry type.
  if (group === "other" && TYPE_GROUP.has(key)) return TYPE_GROUP.get(key)!;
  return group;
}

/** Every section in order: the funnel groups, with each publication type's own section placed after its anchor. */
export function sectionOrder(types: readonly SectionType[] = []): { key: string; label: string }[] {
  const label = new Map<string, string>(FUNNEL_GROUPS.map((g) => [g.key, g.label]));
  const after = new Map<string, { key: string; label: string }[]>();
  let anchor: string = "text";
  for (const t of types) {
    const group = TYPE_GROUP.get(t.key);
    if (group) {
      label.set(group, t.label);
      anchor = group;
      continue;
    }
    after.set(anchor, [...(after.get(anchor) ?? []), { key: `type:${t.key}`, label: t.label }]);
  }
  return FUNNEL_GROUPS.flatMap((g) => [{ key: g.key as string, label: label.get(g.key)! }, ...(after.get(g.key) ?? [])]);
}

function byOrderThenName(a: FunnelSortable, b: FunnelSortable): number {
  return (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

/**
 * Non-empty sections in funnel order, each sorted by sortOrder then name. `types`: the publication types list in its
 * order (Front-end, Back-end, Pro…); without it, only the funnel groups.
 */
export function groupByFunnel<T extends FunnelSortable>(pubs: readonly T[], types: readonly SectionType[] = []): { key: string; label: string; items: T[] }[] {
  const keyOf = new Map(pubs.map((p) => [p, sectionOf(p, types)]));
  return sectionOrder(types)
    .map((s) => ({ key: s.key, label: s.label, items: pubs.filter((p) => keyOf.get(p) === s.key).sort(byOrderThenName) }))
    .filter((g) => g.items.length > 0);
}

/** The same order as one flat list. */
export function sortByFunnel<T extends FunnelSortable>(pubs: readonly T[], types: readonly SectionType[] = []): T[] {
  return groupByFunnel(pubs, types).flatMap((g) => g.items);
}
