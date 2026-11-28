-- iSpy learns from staff type fixes.
ALTER TABLE "ispy_copies" ADD COLUMN "type_learned" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ispy_type_corrections" (
    "id" UUID NOT NULL,
    "feed" TEXT NOT NULL,
    "copy_id" UUID NOT NULL,
    "email_id" UUID,
    "publisher_id" UUID,
    "list_id" UUID,
    "from_address" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "was_type" TEXT NOT NULL,
    "correct_type" TEXT NOT NULL,
    "note" TEXT,
    "corrected_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ispy_type_corrections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ispy_type_corrections_feed_created_at_idx" ON "ispy_type_corrections"("feed", "created_at");
CREATE INDEX "ispy_type_corrections_from_address_idx" ON "ispy_type_corrections"("from_address");
CREATE INDEX "ispy_type_corrections_list_id_idx" ON "ispy_type_corrections"("list_id");
CREATE INDEX "ispy_type_corrections_copy_id_idx" ON "ispy_type_corrections"("copy_id");

-- Platform table: only ispyDb (app.bypass_rls) may read or write.
ALTER TABLE "ispy_type_corrections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ispy_type_corrections" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "ispy_type_corrections";
CREATE POLICY platform_only ON "ispy_type_corrections" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
