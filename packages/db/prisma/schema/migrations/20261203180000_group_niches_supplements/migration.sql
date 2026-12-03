-- A publishing group can have several niches (Agora publishes Financial and Health: MAHA Movie, NewMarket Health).
-- feeds holds a group's niches; feed stays its first one so feed-filtered reads keep working. Other publishers ignore feeds.
ALTER TABLE "ispy_publishers" ADD COLUMN IF NOT EXISTS "feeds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "ispy_publishers" SET "feeds" = ARRAY["feed"] WHERE "type" = 'GROUP' AND cardinality("feeds") = 0;

-- Agora publishes in both niches (Stephen, 2026-12-03).
UPDATE "ispy_publishers" SET "feeds" = ARRAY['FINPUB', 'HEALTH'], "feed" = 'FINPUB', "updated_at" = now()
WHERE "type" = 'GROUP' AND "deleted_at" IS NULL AND lower(btrim("name")) = 'agora';

-- MAHA Movie and NewMarket Health are Agora publishers. Only live publishers (not groups or affiliates) that are not
-- in a group yet are moved, and only when exactly one live Agora group exists.
UPDATE "ispy_publishers" p SET "parent_id" = g.id, "updated_at" = now()
FROM (SELECT min(id::text)::uuid AS id FROM "ispy_publishers" WHERE "type" = 'GROUP' AND "deleted_at" IS NULL AND lower(btrim("name")) = 'agora' HAVING count(*) = 1) g
WHERE p."deleted_at" IS NULL AND p."parent_id" IS NULL AND p."type" NOT IN ('GROUP', 'AFFILIATE')
  AND EXISTS (
    SELECT 1 FROM unnest(array_append(p."aliases", p."name")) AS n
    WHERE regexp_replace(lower(n), '[^a-z]', '', 'g') IN ('maha', 'mahamovie', 'newmarket', 'newmarkethealth')
  );

-- Supplements are products: a publication type of their own, graded in its own Promo Model group.
INSERT INTO "publication_types" ("key", "label", "model_group", "position", "updated_at") VALUES
  ('supplement', 'Supplement', 'own', 3, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
