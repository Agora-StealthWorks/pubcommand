/** Writes the app's API system prompts and answer schemas (apps/web .../readers/rubrics.ts) for the Python readers:
 * r1 (full reading), r2 (second reading) and opening (MODEL_SPEC 4c). */
import { writeFileSync } from "node:fs";
import { R1_SYSTEM, R2_SYSTEM, OPENING_SYSTEM, answerSchema } from "../../../apps/web/src/features/promo-model/readers/rubrics.ts";
const dir = new URL(".", import.meta.url).pathname;
for (const [part, sys] of [["r1", R1_SYSTEM], ["r2", R2_SYSTEM], ["opening", OPENING_SYSTEM]] as const) {
  writeFileSync(dir + `${part}_system.txt`, sys);
  writeFileSync(dir + `${part}_schema.json`, JSON.stringify(answerSchema(part), null, 1));
  console.log("wrote", part, sys.length, "chars");
}
