-- One brand record (docs/DATA-MODEL.md "One brand record"): a registry brand (ispy_brands) that belongs to an
-- organization's brand (brands) takes that brand's id, so the two rows are one record with one id. Registry brands of
-- publishers that are not on PubCommand (competitors, affiliates) keep their own id and no link.
SELECT set_config('app.bypass_rls', 'on', false);

-- 1. One registry brand per organization brand. Every cleared link is audited (`ispy.brand.unlinked`, via
--    one_brand_record). Publications keep their own linked_brand_id on purpose (nothing is lost; the nightly sync
--    and a relink settle them).
--    a) Removed registry brands never hold a link.
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.brand.unlinked', 'ispy_brand', b."id"::text,
       jsonb_build_object('linkedBrandId', b."linked_brand_id"::text, 'reason', 'removed', 'via', 'one_brand_record'), now()
FROM "ispy_brands" b WHERE b."deleted_at" IS NOT NULL AND b."linked_brand_id" IS NOT NULL;
UPDATE "ispy_brands" SET "linked_brand_id" = NULL WHERE "deleted_at" IS NOT NULL AND "linked_brand_id" IS NOT NULL;

--    b) Of several live registry brands linked to one organization brand, the oldest keeps it (staff merge the others
--       in console → Publications when they are the same).
CREATE TEMP TABLE "brand_dup_links" ON COMMIT DROP AS
SELECT r."id", r."linked_brand_id" FROM (
  SELECT "id", "linked_brand_id", row_number() OVER (PARTITION BY "linked_brand_id" ORDER BY "created_at", "id") AS rn
  FROM "ispy_brands" WHERE "linked_brand_id" IS NOT NULL
) r WHERE r.rn > 1;
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.brand.unlinked', 'ispy_brand', d."id"::text,
       jsonb_build_object('linkedBrandId', d."linked_brand_id"::text, 'reason', 'duplicate', 'via', 'one_brand_record'), now()
FROM pg_temp."brand_dup_links" d;
UPDATE "ispy_brands" b SET "linked_brand_id" = NULL FROM pg_temp."brand_dup_links" d WHERE b."id" = d."id";

--    c) A link to an organization brand that no longer exists.
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.brand.unlinked', 'ispy_brand', b."id"::text,
       jsonb_build_object('linkedBrandId', b."linked_brand_id"::text, 'reason', 'dangling', 'via', 'one_brand_record'), now()
FROM "ispy_brands" b
WHERE b."linked_brand_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "brands" x WHERE x."id" = b."linked_brand_id");
UPDATE "ispy_brands" b SET "linked_brand_id" = NULL
WHERE b."linked_brand_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "brands" x WHERE x."id" = b."linked_brand_id");

-- 2. The linked registry brand takes the organization brand's id. ispy_publications.brand_id follows (ON UPDATE CASCADE).
CREATE TEMP TABLE "brand_reid" ON COMMIT DROP AS
SELECT b."id" AS old_id, b."linked_brand_id" AS new_id
FROM "ispy_brands" b
WHERE b."linked_brand_id" IS NOT NULL AND b."id" <> b."linked_brand_id"
  AND NOT EXISTS (SELECT 1 FROM "ispy_brands" o WHERE o."id" = b."linked_brand_id");

UPDATE "ispy_brands" b SET "id" = r.new_id FROM pg_temp."brand_reid" r WHERE b."id" = r.old_id;

-- Its Brain note (registry:brand:<id>) keeps its key in step; the nightly sync rewrites the body.
UPDATE "main_brain_notes" n SET "key" = 'registry:brand:' || r.new_id
FROM pg_temp."brand_reid" r
WHERE n."key" = 'registry:brand:' || r.old_id
  AND NOT EXISTS (SELECT 1 FROM "main_brain_notes" m WHERE m."key" = 'registry:brand:' || r.new_id);
UPDATE "main_brain_notes" n SET "origin_source_ref" = 'registry:brand:' || r.new_id
FROM pg_temp."brand_reid" r WHERE n."origin_source_ref" = 'registry:brand:' || r.old_id;

-- Remembered choices keyed by the brand id.
UPDATE "ispy_settings" s SET "key" = 'brand-unlinked:' || r.new_id
FROM pg_temp."brand_reid" r WHERE s."key" = 'brand-unlinked:' || r.old_id;

-- The audit log is append-only: the change is recorded, and readers map old ids through it
-- (features/publications/one-brand.ts brandIdRedirects).
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.brand.id_changed', 'ispy_brand', r.new_id::text, jsonb_build_object('from', r.old_id::text, 'reason', 'one_brand_record'), now()
FROM pg_temp."brand_reid" r;

SELECT set_config('app.bypass_rls', 'off', false);

-- 3. From now on one live registry brand per organization brand.
CREATE UNIQUE INDEX "ispy_brands_linked_brand_id_live_key" ON "ispy_brands" ("linked_brand_id") WHERE "linked_brand_id" IS NOT NULL AND "deleted_at" IS NULL;
