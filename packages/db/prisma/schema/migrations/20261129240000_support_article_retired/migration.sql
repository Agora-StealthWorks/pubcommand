-- Platform Support: a guide staff (or a platform agent) took down. The repository sync leaves it
-- down even though its file still exists; "Restore" brings it back.
ALTER TABLE "platform_support_articles" ADD COLUMN "retired_at" TIMESTAMP(3);
ALTER TABLE "platform_support_articles" ADD COLUMN "retired_by_id" UUID;
