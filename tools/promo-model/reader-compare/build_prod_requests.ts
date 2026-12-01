/**
 * Builds the EXACT production reader requests (system prompt, user input, schema, effort) for parts r1, r2 and opening
 * of the 158 training promos, with the app's own code: `buildBlindRequest` (readers/firewall.ts) on the copy the
 * pipeline would read (`cleanForModel`: cleanCopy + the promo's code stripped), with the launch month and offer type the
 * pipeline passes for a backtest (no web search).
 *
 *   modules/node_modules/.bin/tsx tools/promo-model/reader-compare/build_prod_requests.ts [outFile]
 *
 * RESULTS RULE: from results_only/promo_key_map.csv this reads ONLY promo_file_number, key, prod, bucket and date
 * (as export_training_readings.ts does). pull / pull_rank are never read. The key is used only to strip the code
 * from the copy, as the pipeline does; it never reaches a request.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanCopy, metadataTokens, stripTokens } from "../../../modules/promo-studio/model/clean";
import { buildBlindRequest } from "../../../apps/web/src/features/promo-model/readers/firewall";

const here = dirname(fileURLToPath(import.meta.url));
const data = join(here, "..", "testbed");
const out = process.argv[2] ?? join(here, "prod_requests.jsonl");

/** pipeline.ts cleanForModel, copied (pipeline.ts imports the database, so it cannot be loaded here). */
function cleanForModel(text: string, meta: { promoCode?: string | null; codes?: readonly string[] }): string {
  const tokens = [...metadataTokens(meta), ...(meta.codes ?? []).filter((c) => c.trim().length >= 3)];
  return stripTokens(cleanCopy(text).text, tokens).replace(/[ \t]+\n/g, "\n").trim();
}

/** CSV reader (quoted fields allowed) that returns only the requested columns (as export_training_readings.ts). */
function readColumns(file: string, columns: readonly string[]): Record<string, string>[] {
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
      } else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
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
const rows = readColumns(join(data, "results_only/promo_key_map.csv"), ["promo_file_number", "key", "prod", "bucket", "date"]);
for (const r of rows) if (!/^\d{4}-\d{2}/.test(r.date!) || !["fe", "be"].includes(r.bucket!)) throw new Error(`bad row for promo ${r.promo_file_number}`);

const outLines: string[] = [];
let sameExcerpt = 0;
for (const row of rows) {
  const n = Number(row.promo_file_number);
  const file = `promo_${String(n).padStart(3, "0")}.txt`;
  const raw = readFileSync(join(data, "inputs/promo_copy_full", file), "utf8");
  const copy = cleanForModel(raw, { promoCode: row.key, codes: [row.key!] });
  const launchMonth = row.date!.slice(0, 7);
  const offerType = row.bucket === "be" ? "back-end" : "front-end";
  const reqs = {
    r1: buildBlindRequest("r1", { copy }),
    r2: buildBlindRequest("r2", { copy, offerType, launchMonth, current: false }),
    opening: buildBlindRequest("opening", { copy }),
  };
  const stored = readFileSync(join(data, "inputs/promo_copy_excerpts", file), "utf8");
  const ours = (reqs.r2.input[0] as { text: string }).text.replace(/^<promo>\n/, "").replace(/\n<\/promo>$/, "");
  if (ours === stored || ours.replace(/\s+/g, " ").trim() === stored.replace(/\s+/g, " ").trim()) sameExcerpt++;
  for (const [part, r] of Object.entries(reqs)) {
    if (r.input.length !== 1 || r.input[0]!.type !== "text") throw new Error("unexpected input shape");
    outLines.push(JSON.stringify({ n, part, rubricVersion: r.rubricVersion, system: r.system, user: (r.input[0] as { text: string }).text, schema: r.schema, effort: r.effort, maxTokens: r.maxTokens, webSearch: r.webSearch ?? null, inputNotes: r.inputNotes }));
  }
}
writeFileSync(out, outLines.join("\n") + "\n");
console.log(`wrote ${outLines.length} requests for ${rows.length} promos; r2 excerpt equal to the testbed excerpt file (whitespace-normalised) for ${sameExcerpt}/${rows.length}`);
