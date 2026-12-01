/** Writes the API rubric-2 system prompt and answer schema (apps/web .../readers/rubrics.ts) for the Python readers. */
import { writeFileSync } from "node:fs";
import { R2_SYSTEM, answerSchema } from "../../../apps/web/src/features/promo-model/readers/rubrics";
const dir = new URL(".", import.meta.url).pathname;
writeFileSync(dir + "r2_system.txt", R2_SYSTEM);
writeFileSync(dir + "r2_schema.json", JSON.stringify(answerSchema("r2"), null, 1));
console.log("wrote", R2_SYSTEM.length, "chars");
