-- AI usage made from the admin console on another organization's promo is logged on the console workspace,
-- with the owning organization and promo here. Nullable, additive.
ALTER TABLE "ai_usage_logs" ADD COLUMN "metadata" JSONB;
