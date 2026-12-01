/**
 * Writes modules/promo-studio/model/artifacts/training-readings.json: the testbed's stored blind readings of the
 * 158 training promos (r1, r2 and the opening reading), keyed by creative code, for the promo-model.backfill job.
 * Offline only; the app never reads the testbed.
 *
 *   pnpm --filter @pubcommand/db exec tsx ../../tools/promo-model/export_training_readings.ts
 *
 * RESULTS RULE: from results_only/promo_key_map.csv this reads ONLY promo_file_number, key, prod, bucket and date.
 * From blind_lead_reading_158.csv it reads ONLY key and the opening answers. pull / pull_rank are never read, so the
 * output holds no results.
 *
 * Copy hash: sha256 of the whitespace-normalised cleanCopy() of testbed/inputs/promo_copy_full/promo_NNN.txt (the
 * text the readers were given), the same normalisation as copyHash() in apps/web/src/features/promo-model/readers/run.ts.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanCopy } from "../../modules/promo-studio/model/clean";

const here = dirname(fileURLToPath(import.meta.url));
const data = process.env.PROMO_MODEL_DATA ?? join(here, "testbed");
const out = join(here, "../../modules/promo-studio/model/artifacts/training-readings.json");

/** Minimal CSV reader (quoted fields allowed) that returns only the requested columns. */
function readColumns(file: string, columns: readonly string[]): Record<string, string>[] {
  const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const split = (line: string) => {
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        cells.push(cur);
        cur = "";
      }
      else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  const header = split(lines[0]!);
  const index = columns.map((c) => {
    const i = header.indexOf(c);
    if (i < 0) throw new Error(`${file}: no column ${c}`);
    return i;
  });
  return lines.slice(1).map((line) => {
    const cells = split(line);
    return Object.fromEntries(columns.map((c, j) => [c, cells[index[j]!] ?? ""]));
  });
}

const readJsonl = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);

const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const copyHash = (text: string) => createHash("sha256").update(text.normalize("NFC").replace(/\s+/g, " ").trim()).digest("hex");

const keyMap = readColumns(join(data, "results_only/promo_key_map.csv"), ["promo_file_number", "key", "prod", "bucket", "date"]);
const OPENING_INTS = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic", "gut"] as const;
const opening = new Map(readColumns(join(data, "blind_lead_reading_158.csv"), ["key", ...OPENING_INTS, "type", "fmt"]).map((r) => [r.key, r]));
const without = (r: Record<string, unknown>) => {
  const { n: _n, ...rest } = r;
  return rest;
};
const r1 = new Map(readJsonl(join(data, "full_blind_reading_raw.jsonl")).map((r) => [Number(r.n), without(r)]));
const r2 = new Map(readJsonl(join(data, "round2_reading_raw.jsonl")).map((r) => [Number(r.n), without(r)]));

const promos = keyMap
  .map((row) => {
    const n = Number(row.promo_file_number);
    const text = readFileSync(join(data, "inputs/promo_copy_full", `promo_${String(n).padStart(3, "0")}.txt`), "utf8");
    const op = opening.get(row.key);
    return {
      n,
      key: row.key,
      codeKey: normalizeCode(row.key),
      product: row.prod,
      bucket: row.bucket,
      launchMonth: row.date.slice(0, 7),
      copyHash: copyHash(cleanCopy(text).text),
      r1: r1.get(n) ?? null,
      r2: r2.get(n) ?? null,
      opening: op
        ? { ...Object.fromEntries(OPENING_INTS.map((k) => [k, Math.round(Number(op[k]))])), type: op.type, fmt: op.fmt }
        : null,
    };
  })
  .sort((a, b) => a.n - b.n);

writeFileSync(
  out,
  `${JSON.stringify(
    {
      NOTE: "Stored testbed readings of the 158 training promos (no results). Written by tools/promo-model/export_training_readings.ts.",
      copyHashOf: "cleanCopy(testbed/inputs/promo_copy_full/promo_NNN.txt), whitespace-normalised, sha256",
      rubricVersions: { r1: "r1-v1", r2: "r2-v1", opening: "opening-v1" },
      readerModel: "claude-testbed",
      sources: { r1: "full_blind_reading_raw.jsonl", r2: "round2_reading_raw.jsonl", opening: "blind_lead_reading_158.csv" },
      promos,
    },
    null,
    0,
  )}\n`,
);
console.log(`wrote ${promos.length} promos: r1 ${promos.filter((p) => p.r1).length}, r2 ${promos.filter((p) => p.r2).length}, opening ${promos.filter((p) => p.opening).length}`);
