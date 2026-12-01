import { defineJob } from "@/lib/jobs/types";
import { runModelWatch } from "@/features/promo-model/playground/watch";

/**
 * Promo Model playground, new-model watch: once a week, list reader models new on OpenRouter since the last check
 * (shown on Promo Model → Playground as "New models to try"). Reads the public model list only: it never runs a
 * paid test and never changes the production readers.
 */
export const promoModelModelWatch = defineJob({
  name: "promo-model.model-watch",
  description: "Promo Model playground: list reader models new on OpenRouter since last week (no paid tests).",
  schedule: "17 7 * * 1",
  async run() {
    return runModelWatch();
  },
});
