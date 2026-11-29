-- iSpy brands (franchises) between publishers and publications:
-- Group → Publisher (organization) → Brand → Publication (Publication Setup record) → Lists.
CREATE TABLE "ispy_brands" (
    "id" UUID NOT NULL,
    "publisher_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "linked_brand_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "ispy_brands_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ispy_brands_publisher_id_idx" ON "ispy_brands"("publisher_id");
CREATE INDEX "ispy_brands_linked_brand_id_idx" ON "ispy_brands"("linked_brand_id");
ALTER TABLE "ispy_brands" ADD CONSTRAINT "ispy_brands_publisher_id_fkey" FOREIGN KEY ("publisher_id") REFERENCES "ispy_publishers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ispy_publications" ADD COLUMN "brand_id" UUID;
CREATE INDEX "ispy_publications_brand_id_idx" ON "ispy_publications"("brand_id");
ALTER TABLE "ispy_publications" ADD CONSTRAINT "ispy_publications_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "ispy_brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Platform table: only ispyDb (app.bypass_rls) may read or write.
ALTER TABLE "ispy_brands" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ispy_brands" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "ispy_brands";
CREATE POLICY platform_only ON "ispy_brands" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());

-- Every publication already linked to a PubCommand brand gets that brand as its iSpy brand,
-- one per publisher and brand.
INSERT INTO "ispy_brands" ("id", "publisher_id", "name", "linked_brand_id", "updated_at")
SELECT gen_random_uuid(), p."publisher_id", b."name", p."linked_brand_id", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "publisher_id", "linked_brand_id" FROM "ispy_publications" WHERE "linked_brand_id" IS NOT NULL AND "deleted_at" IS NULL) p
JOIN "brands" b ON b."id" = p."linked_brand_id";
UPDATE "ispy_publications" pub SET "brand_id" = br."id"
FROM "ispy_brands" br
WHERE br."publisher_id" = pub."publisher_id" AND br."linked_brand_id" = pub."linked_brand_id" AND pub."brand_id" IS NULL;
