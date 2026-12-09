export async function register() {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const secret = process.env.AUTH_SECRET ?? "";
  if (secret.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  if (!process.env.ROOT_DOMAIN) throw new Error("ROOT_DOMAIN is required.");
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Record every AI request and apply the admins' per-feature models (Console → AI Models).
    const { startAiTelemetry } = await import("./features/ai-models/telemetry");
    startAiTelemetry();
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
    // Promo model versions (register the shipped ones, promote the production version, record adopted experiments),
    // then the Master Brain notes, written once if missing (the monthly promo-model.brain job keeps them current).
    const { ensureModelVersions } = await import("./features/promo-model/versions");
    const { ensurePromoModelNotes } = await import("./features/promo-model/run-brain");
    void ensureModelVersions()
      .catch((error: unknown) => console.warn("[promo-model] model versions failed", error))
      .then(() => ensurePromoModelNotes())
      .catch((error: unknown) => console.warn("[promo-model] brain notes failed", error));
    // Calendar promos made during the deploy window become promo projects (idempotent; cheap when none are left), and
    // old calendar promo Brain notes of draft promos are retired. Never blocks boot.
    const { ensurePromoProjectsSwitchedOver } = await import("./features/promo-projects/switch-over");
    void ensurePromoProjectsSwitchedOver().catch((error: unknown) => console.warn("[promo-projects] switch-over check failed", error));
    // Live Rooms: every brand without a room address gets one (Free Market Society keeps watch.freemarketsociety.org,
    // saved first; everyone else gets <org slug>.<root>/live). Never overwrites a stored address. Never blocks boot.
    const { applyDefaultRoomAddresses } = await import("./features/rooms/boot-defaults");
    void applyDefaultRoomAddresses().catch((error: unknown) => console.warn("[rooms] default room addresses failed", error));
    // Every publishing schedule on the Calendar now, not at the next 04:23 job (idempotent; runs per publication are
    // serialized by an advisory lock, so two instances booting together never double an item). Never blocks boot.
    const { syncScheduleFeedForAll } = await import("./features/calendar/schedule-feed");
    void syncScheduleFeedForAll({ reason: "boot" })
      .then((total) => console.log("[schedule-feed] boot run", total))
      .catch((error: unknown) => console.warn("[schedule-feed] boot run failed", error));
  }
}
