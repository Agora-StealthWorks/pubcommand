-- Universal promo record: one row per real-world promo, platform-wide.
-- Additive only. A promo keeps its owner organization (organization_id); `ownership` says whether it is the
-- owner's own promo (internal), a market/competitor promo every organization may read (external), or an
-- affiliate send (affiliate). `merged_into_id` marks a duplicate folded into the surviving promo (soft: the row
-- stays, old links resolve to the winner). Adding columns with constant defaults takes no table rewrite.

ALTER TABLE "promos" ADD COLUMN "ownership" TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE "promos" ADD COLUMN "merged_into_id" UUID;
ALTER TABLE "promos" ADD CONSTRAINT "promos_ownership_check" CHECK ("ownership" IN ('internal', 'external', 'affiliate'));
ALTER TABLE "promos" ADD CONSTRAINT "promos_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "promos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "promos_ownership_idx" ON "promos"("ownership");
CREATE INDEX "promos_merged_into_id_idx" ON "promos"("merged_into_id");

-- Possible duplicates for the admin review tab (pairs can span organizations, so a platform table).
CREATE TABLE "promo_duplicate_flags" (
    "id" UUID NOT NULL,
    "left_promo_id" UUID NOT NULL,
    "right_promo_id" UUID NOT NULL,
    "left_org_id" UUID,
    "right_org_id" UUID,
    "rule" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reason" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promo_duplicate_flags_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promo_duplicate_flags_status_check" CHECK ("status" IN ('open', 'merged', 'not_duplicate', 'variant'))
);
CREATE UNIQUE INDEX "promo_duplicate_flags_left_promo_id_right_promo_id_key" ON "promo_duplicate_flags"("left_promo_id", "right_promo_id");
CREATE INDEX "promo_duplicate_flags_status_created_at_idx" ON "promo_duplicate_flags"("status", "created_at");

ALTER TABLE "promo_duplicate_flags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promo_duplicate_flags" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "promo_duplicate_flags";
CREATE POLICY platform_only ON "promo_duplicate_flags" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
