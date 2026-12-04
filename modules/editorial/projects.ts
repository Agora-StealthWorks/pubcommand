/**
 * Promo projects on the Calendar (promo_projects): pure rules for stage lists, the Promo projects board and the
 * launch event. No database access here (apps/web/src/features/promo-projects reads and writes).
 */
import { isDay } from "./dates";

export type StageRow = {
  id: string;
  brandId: string | null;
  name: string;
  color: string;
  sortOrder: number;
  isLaunch: boolean;
  opensCopy: boolean;
  isClosed: boolean;
  autoAnalyze: boolean;
};

/**
 * The list a brand uses: its own stages when it has any, otherwise the organization default (brand null). Never
 * mixed. In list order.
 */
export function effectiveStages<T extends Pick<StageRow, "brandId" | "sortOrder" | "name">>(rows: readonly T[], brandId: string | null): T[] {
  const own = brandId ? rows.filter((r) => r.brandId === brandId) : [];
  const list = own.length ? own : rows.filter((r) => r.brandId === null);
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/** Does this brand have its own list? */
export function hasOwnStages(rows: readonly Pick<StageRow, "brandId">[], brandId: string): boolean {
  return rows.some((r) => r.brandId === brandId);
}

/** The Idea stage of a list: the first stage in order (projects there sit in the Idea backlog). */
export function ideaStageId(list: readonly Pick<StageRow, "id" | "sortOrder">[]): string | null {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? null;
}

/** "Tabled": a closed stage that is not the launch stage and is called Tabled (it joins the Idea backlog). */
export function isTabled(stage: Pick<StageRow, "name" | "isClosed" | "isLaunch">): boolean {
  return stage.isClosed && !stage.isLaunch && /^tabled$/i.test(stage.name.trim());
}

/** A project gets its launch event once it is past the Idea stage and still open, or at the launch stage. */
export function projectSchedulable(stage: Pick<StageRow, "id" | "isClosed" | "isLaunch">, list: readonly Pick<StageRow, "id" | "sortOrder">[]): boolean {
  if (stage.id === ideaStageId(list)) return false;
  return !stage.isClosed || stage.isLaunch;
}

/** The date a project shows: its launch date, else its targeted date; "est." when estimated or only targeted. */
export function projectDate(p: { launchDate: string | null; targetedDate: string | null; launchEstimated: boolean }): { day: string | null; estimated: boolean } {
  if (isDay(p.launchDate)) return { day: p.launchDate, estimated: p.launchEstimated };
  if (isDay(p.targetedDate)) return { day: p.targetedDate, estimated: true };
  return { day: null, estimated: false };
}

// ── Settings → Calendar: stage list edits ──────────────────────────────────────────────────────────────────────

export const STAGE_NAME_MAX = 60;
export const STAGE_LIST_MAX = 40;

export function cleanStageName(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, STAGE_NAME_MAX);
}

export function cleanColor(raw: unknown, fallback = "#7f77dd"): string {
  const value = String(raw ?? "").trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

export type StageEdit = { id: string; name: string; color: string; isLaunch: boolean; opensCopy: boolean; isClosed: boolean; autoAnalyze: boolean };

/** Checks a whole list as saved from the form: names filled and unique, at most one launch stage, at least one open stage. */
export function checkStageList(list: readonly Pick<StageEdit, "name" | "isLaunch" | "isClosed">[]): string | null {
  if (!list.length) return "Keep at least one stage.";
  if (list.length > STAGE_LIST_MAX) return `A list can have at most ${STAGE_LIST_MAX} stages.`;
  if (list.some((s) => !s.name)) return "Every stage needs a name.";
  const seen = new Set<string>();
  for (const s of list) {
    const key = s.name.toLowerCase();
    if (seen.has(key)) return `Two stages are called "${s.name}". Give each its own name.`;
    seen.add(key);
  }
  if (list.filter((s) => s.isLaunch).length > 1) return "Only one stage can launch the promo.";
  if (!list.some((s) => !s.isClosed)) return "Keep at least one open stage (not closed).";
  return null;
}

/**
 * Where each project goes when a list is replaced: a stage of the new list with the same name, else the one chosen
 * in `picked` (old stage id → new stage id), else null (the form must ask).
 */
export function mapStagesByName(
  from: readonly Pick<StageRow, "id" | "name">[],
  to: readonly Pick<StageRow, "id" | "name">[],
  picked: Record<string, string> = {},
): Map<string, string | null> {
  const byName = new Map(to.map((s) => [s.name.trim().toLowerCase(), s.id]));
  const ids = new Set(to.map((s) => s.id));
  return new Map(from.map((s) => [s.id, picked[s.id] && ids.has(picked[s.id]!) ? picked[s.id]! : (byName.get(s.name.trim().toLowerCase()) ?? null)]));
}

// ── The Promo projects board ───────────────────────────────────────────────────────────────────────────────────

export type BoardRow = {
  id: string;
  title: string;
  pubCode: string | null;
  pubName: string | null;
  /** The registry publication's type key (publication_types), or null. */
  typeKey: string | null;
  stage: Pick<StageRow, "id" | "name" | "color" | "isClosed" | "isLaunch" | "sortOrder">;
  stageList: readonly Pick<StageRow, "id" | "sortOrder">[];
  format: string | null;
  launchDate: string | null;
  targetedDate: string | null;
  launchEstimated: boolean;
  copywriters: string[];
  gurus: string[];
  brandName: string;
};

export type BoardSection<T extends BoardRow = BoardRow> = { key: string; label: string; rows: T[] };
export type BoardSort = { by: "pub" | "stage" | "date" | "promo" | "copywriter" | "guru"; dir: "asc" | "desc" };

export const RELEAD_FORMAT = "Re-lead";

const isRelead = (r: BoardRow) => (r.format ?? "").trim().toLowerCase() === RELEAD_FORMAT.toLowerCase() || /^re-?lead\b/i.test(r.stage.name.trim());

export function parseSort(by: string | undefined, dir: string | undefined): BoardSort {
  const keys: BoardSort["by"][] = ["pub", "stage", "date", "promo", "copywriter", "guru"];
  return { by: keys.includes(by as BoardSort["by"]) ? (by as BoardSort["by"]) : "date", dir: dir === "desc" ? "desc" : "asc" };
}

export function sortRows<T extends BoardRow>(rows: readonly T[], sort: BoardSort): T[] {
  const text = (r: BoardRow): string => {
    switch (sort.by) {
      case "pub":
        return (r.pubCode ?? r.pubName ?? "").toLowerCase();
      case "promo":
        return r.title.toLowerCase();
      case "copywriter":
        return (r.copywriters[0] ?? "").toLowerCase();
      case "guru":
        return (r.gurus[0] ?? "").toLowerCase();
      default:
        return "";
    }
  };
  const sign = sort.dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (sort.by === "stage") return sign * (a.stage.sortOrder - b.stage.sortOrder) || a.title.localeCompare(b.title);
    if (sort.by === "date") {
      const da = projectDate(a).day;
      const db = projectDate(b).day;
      // Undated projects last either way.
      if (!da || !db) return da ? -1 : db ? 1 : a.title.localeCompare(b.title);
      return sign * da.localeCompare(db) || a.title.localeCompare(b.title);
    }
    const ta = text(a);
    const tb = text(b);
    if (!ta || !tb) return ta ? -1 : tb ? 1 : a.title.localeCompare(b.title);
    return sign * ta.localeCompare(tb) || a.title.localeCompare(b.title);
  });
}

/** Search and publication filter (search reads the promo title, publication, copywriters and gurus). */
export function filterRows<T extends BoardRow>(rows: readonly T[], q: string | undefined, pub: string | undefined): T[] {
  const needle = (q ?? "").trim().toLowerCase();
  return rows.filter((r) => {
    if (pub && r.pubCode !== pub && r.pubName !== pub) return false;
    if (!needle) return true;
    return [r.title, r.pubCode, r.pubName, r.brandName, ...r.copywriters, ...r.gurus].some((v) => (v ?? "").toLowerCase().includes(needle));
  });
}

/**
 * The board's sections. Pipeline: one section per publication type in the registry's order (only types with
 * projects), then "Other" (no publication or no type), then "Planned re-leads". Then the Idea backlog: projects in the
 * Idea stage (plus Tabled when upcomingOnly is off), one section per type ("Front-end ideas"…). With upcomingOnly,
 * closed stages drop out.
 */
export function boardSections<T extends BoardRow>(
  rows: readonly T[],
  types: readonly { key: string; label: string }[],
  options: { upcomingOnly: boolean; sort: BoardSort },
): { pipeline: BoardSection<T>[]; backlog: BoardSection<T>[] } {
  const backlogRows: T[] = [];
  const pipelineRows: T[] = [];
  for (const r of rows) {
    const idea = r.stage.id === ideaStageId(r.stageList);
    if (idea || (!options.upcomingOnly && isTabled(r.stage))) backlogRows.push(r);
    else if (!options.upcomingOnly || !r.stage.isClosed) pipelineRows.push(r);
  }
  const typeLabel = new Map(types.map((t) => [t.key, t.label]));
  const group = (list: T[], suffix: string, withRelead: boolean): BoardSection<T>[] => {
    const out: BoardSection<T>[] = [];
    const releads = withRelead ? list.filter(isRelead) : [];
    const rest = list.filter((r) => !releads.includes(r));
    for (const t of types) {
      const inType = rest.filter((r) => r.typeKey === t.key);
      if (inType.length) out.push({ key: `${t.key}${suffix ? "-ideas" : ""}`, label: `${t.label}${suffix}`, rows: sortRows(inType, options.sort) });
    }
    const other = rest.filter((r) => !r.typeKey || !typeLabel.has(r.typeKey));
    if (other.length) out.push({ key: `other${suffix ? "-ideas" : ""}`, label: `Other${suffix}`, rows: sortRows(other, options.sort) });
    if (releads.length) out.push({ key: "releads", label: "Planned re-leads", rows: sortRows(releads, options.sort) });
    return out;
  };
  return { pipeline: group(pipelineRows, "", true), backlog: group(backlogRows, " ideas", false) };
}
