/**
 * Reader answers → the model's feature rows, as tools/promo-model/common.py builds them, using the production model
 * artifact's own feature lists (so a version that drops traits, such as v1.1, is tested on its own inputs). Pure.
 *
 * - Full reading (4a): the artifact's numeric answers (missing ones filled with the sample's median), the category
 *   one-hots the artifact names, `is_backend`.
 * - Second reading (4b): the numeric answers (median-filled), `is_backend`, and each `x*is_backend` interaction.
 * - Opening (4c): the nine 0-3 scores, gut, lead type and format one-hots, their sum, `is_backend`.
 * - Traits (4d): the counted book traits named by the artifact, read from the testbed's stored values.
 */
import type { PromoModelArtifact } from "../../../../../../modules/promo-studio/model";

type Answer = string | number | null | undefined;
type Record_ = Record<string, Answer>;

const LEAD_TYPES: Record<string, string> = { offer: "O", promise: "P", problem_solution: "R", secret: "S", proclamation: "C", story: "T" };
const FORMATS: Record<string, string> = { letter: "L", video: "V", interview: "V", video_or_interview: "V", event: "E", not_a_lead: "X" };
const OPENING_SCORES = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"] as const;

const num = (v: Answer): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Median of each field over the sample (pandas `median()` skips missing values). */
export function medians(rows: readonly Record_[], fields: readonly string[]): Record<string, number> {
  return Object.fromEntries(fields.map((f) => [f, median(rows.map((r) => num(r[f])).filter((v): v is number => v !== null))]));
}

function vector(features: readonly string[], values: Map<string, number>, isBackend: number): number[] {
  return features.map((name) => {
    if (name === "is_backend") return isBackend;
    if (name.endsWith("*is_backend")) return (values.get(name.slice(0, -"*is_backend".length)) ?? 0) * isBackend;
    return values.get(name) ?? 0;
  });
}

export function fullRow(art: PromoModelArtifact, answers: Record_, med: Record<string, number>, backEnd: boolean): number[] {
  const values = new Map<string, number>();
  for (const f of Object.keys(art.parts.a.impute)) values.set(f, num(answers[f]) ?? med[f] ?? 0);
  for (const o of art.parts.a.onehot) values.set(o.name, String(answers[o.field] ?? "") === o.level ? 1 : 0);
  return vector(art.parts.a.features, values, backEnd ? 1 : 0);
}

export function secondRow(art: PromoModelArtifact, answers: Record_, med: Record<string, number>, backEnd: boolean): number[] {
  const values = new Map<string, number>();
  for (const f of Object.keys(art.parts.b.impute)) values.set(f, num(answers[f]) ?? med[f] ?? 0);
  return vector(art.parts.b.features, values, backEnd ? 1 : 0);
}

export function openingRow(art: PromoModelArtifact, answers: Record_, backEnd: boolean): number[] {
  const values = new Map<string, number>();
  let sum9 = 0;
  for (const k of OPENING_SCORES) {
    const v = num(answers[k]) ?? 0;
    values.set(k, v);
    sum9 += v;
  }
  values.set("gut", num(answers.gut) ?? 0).set("sum9", sum9);
  const type = LEAD_TYPES[String(answers.type ?? "")] ?? String(answers.type ?? "");
  const fmt = FORMATS[String(answers.fmt ?? "")] ?? String(answers.fmt ?? "");
  for (const t of "OPRSCT") values.set(`type_${t}`, type === t ? 1 : 0);
  for (const t of "LVEX") values.set(`fmt_${t}`, fmt === t ? 1 : 0);
  return vector(art.parts.c.features, values, backEnd ? 1 : 0);
}

export function traitsRow(art: PromoModelArtifact, traits: Record<string, number>, backEnd: boolean): number[] {
  return vector(art.parts.d.features, new Map(Object.entries(traits)), backEnd ? 1 : 0);
}

/** A small CSV reader (quoted fields, commas inside quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((c) => c !== ""));
  return body.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
}
