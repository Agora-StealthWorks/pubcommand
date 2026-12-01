/**
 * Validates reader replies with the app's own validator (readers/rubrics.ts validateAnswers) and averages the runs the
 * way the pipeline does (modules/promo-studio/model averageRuns: numbers averaged, categories from the first run).
 *
 *   modules/node_modules/.bin/tsx tools/promo-model/reader-compare/validate_prod_answers.ts <part> <outPrefix> <run1.jsonl> <run2.jsonl>
 *
 * Input rows: `{n, raw: {...}}` (run_prod_requests.py) or `{n, ...answers, _meta}` (run_reader_openrouter.py).
 * Writes <outPrefix>_run1.jsonl, <outPrefix>_run2.jsonl (validated answers, metadata kept under `_` keys) and
 * <outPrefix>_avg.jsonl (the averaged answers the scorer would receive). Fails if any reply does not validate.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { averageRuns, type Answer } from "../../../modules/promo-studio/model/score";
import { validateAnswers, type ReaderPart } from "../../../apps/web/src/features/promo-model/readers/rubrics";

const [part, prefix, ...files] = process.argv.slice(2) as [Exclude<ReaderPart, "h2h">, string, ...string[]];
if (!part || !prefix || files.length === 0) throw new Error("usage: <part> <outPrefix> <run files...>");

const runs = files.map((file, i) => {
  const byN = new Map<number, Record<string, Answer>>();
  const out: string[] = [];
  for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
    const row = JSON.parse(line) as Record<string, unknown>;
    const n = Number(row.n);
    const raw = (row.raw ?? Object.fromEntries(Object.entries(row).filter(([k]) => k !== "n" && !k.startsWith("_")))) as Record<string, unknown>;
    const v = validateAnswers(part, raw);
    if (!v.ok) throw new Error(`${file} promo ${n}: ${v.problem}`);
    if (byN.has(n)) throw new Error(`${file}: promo ${n} twice`);
    byN.set(n, v.answers);
    const meta = Object.fromEntries(Object.entries(row).filter(([k]) => k.startsWith("_")));
    out.push(JSON.stringify({ n, ...v.answers, ...meta }));
  }
  if (byN.size !== 158) throw new Error(`${file}: ${byN.size} promos, want 158`);
  writeFileSync(`${prefix}_run${i + 1}.jsonl`, out.sort((a, b) => Number(JSON.parse(a).n) - Number(JSON.parse(b).n)).join("\n") + "\n");
  return byN;
});

const ns = [...runs[0]!.keys()].sort((a, b) => a - b);
writeFileSync(`${prefix}_avg.jsonl`, ns.map((n) => JSON.stringify({ n, ...averageRuns(runs.map((r) => r.get(n)!)) })).join("\n") + "\n");
console.log(`${part}: ${runs.length} runs x ${ns.length} promos validated; averaged -> ${prefix}_avg.jsonl`);
