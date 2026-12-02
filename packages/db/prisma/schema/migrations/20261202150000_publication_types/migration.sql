-- Publication types (Front-end, Back-end, Pro…): one site-wide list, edited in Console → Settings → Publication types.
-- ispy_publications.funnel keeps its stored values: front_end and back_end are seeded as keys, so no data is rewritten.
-- model_group: how the Promo Model grades promos of the type (front_end | back_end | own = its own group | none).
CREATE TABLE IF NOT EXISTS "publication_types" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "model_group" TEXT NOT NULL DEFAULT 'none',
  "position" INTEGER NOT NULL DEFAULT 0,
  "archived_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "publication_types_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "publication_types_model_group_check" CHECK ("model_group" IN ('front_end', 'back_end', 'own', 'none')),
  CONSTRAINT "publication_types_key_check" CHECK ("key" ~ '^[a-z][a-z0-9_]{0,39}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS "publication_types_key_key" ON "publication_types"("key");

INSERT INTO "publication_types" ("key", "label", "model_group", "position", "updated_at") VALUES
  ('front_end', 'Front-end', 'front_end', 0, CURRENT_TIMESTAMP),
  ('back_end', 'Back-end', 'back_end', 1, CURRENT_TIMESTAMP),
  ('pro', 'Pro', 'own', 2, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Platform table: only code that sets app.bypass_rls (platformTx / ispyDb) may read or write.
ALTER TABLE "publication_types" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publication_types" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "publication_types";
CREATE POLICY platform_only ON "publication_types" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());

-- A publication's type must be a listed key: the foreign key replaces the fixed front_end / back_end check
-- (migration 20261201120000). Every stored value already passed that check, so every one is a seeded key.
ALTER TABLE "ispy_publications" DROP CONSTRAINT IF EXISTS "ispy_publications_funnel_check";
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ispy_publications_funnel_fkey') THEN
    ALTER TABLE "ispy_publications" ADD CONSTRAINT "ispy_publications_funnel_fkey"
      FOREIGN KEY ("funnel") REFERENCES "publication_types"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
