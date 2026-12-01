export async function register() {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const secret = process.env.AUTH_SECRET ?? "";
  if (secret.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  if (!process.env.ROOT_DOMAIN) throw new Error("ROOT_DOMAIN is required.");
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobRunner } = await import("./lib/jobs/runner");
    startJobRunner();
    const { startServerSampler } = await import("./features/usage/record");
    startServerSampler();
    // The usage docs as Operations Brain reference notes. Never blocks boot.
    const { syncReference } = await import("./features/usage/reference");
    void syncReference().catch((error: unknown) => console.warn("[usage] reference sync failed", error));
    // Platform Support tutorials and the changelog (docs/tutorials, docs/changelog). Never blocks boot.
    const { syncPlatformSupport } = await import("./features/platform-support/sync");
    void syncPlatformSupport().catch((error: unknown) => console.warn("[support] tutorial and changelog sync failed", error));
    // Promo model Master Brain notes, written once if missing (the monthly promo-model.brain job keeps them current).
    const { ensurePromoModelNotes } = await import("./features/promo-model/run-brain");
    void ensurePromoModelNotes().catch((error: unknown) => console.warn("[promo-model] brain notes failed", error));
  }
}
