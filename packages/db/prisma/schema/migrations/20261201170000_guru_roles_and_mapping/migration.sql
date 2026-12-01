-- Two guru levels and the publications.auto-map job (docs/DATA-MODEL.md "Guru roles and auto-mapping").
-- Idempotent: every statement can run twice.

-- 1. Who set a guru ↔ publication link's role: 'auto' (an import, a mailing list, Publication Setup, the auto-map
--    job) or 'staff' (a person, in the console). The auto-map job never changes a 'staff' link.
ALTER TABLE "ispy_guru_publications" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE "ispy_guru_publications" DROP CONSTRAINT IF EXISTS "ispy_guru_publications_source_check";
ALTER TABLE "ispy_guru_publications" ADD CONSTRAINT "ispy_guru_publications_source_check" CHECK ("source" IN ('auto', 'staff'));

-- Links a person made or changed in the console (audited as ispy.guru.linked) are the staff's.
UPDATE "ispy_guru_publications" gp SET "source" = 'staff'
WHERE gp."source" <> 'staff'
  AND EXISTS (
    SELECT 1 FROM "platform_audit_logs" a
    WHERE a."action" = 'ispy.guru.linked' AND a."target_type" = 'ispy_guru'
      AND a."target_id" = gp."guru_id"::text AND a."metadata"->>'publicationId' = gp."publication_id"::text
  );

-- 2. Two levels: lead, co-editor, editor and similar become 'editor'; everything else (contributor, analyst, guest)
--    'contributor'.
ALTER TABLE "ispy_guru_publications" DROP CONSTRAINT IF EXISTS "ispy_guru_publications_role_check";
UPDATE "ispy_guru_publications" SET "role" = CASE
    WHEN lower("role") ~ '(lead|editor|chief)' THEN 'editor'
    ELSE 'contributor'
  END
WHERE "role" IS DISTINCT FROM 'editor' AND "role" IS DISTINCT FROM 'contributor';
ALTER TABLE "ispy_guru_publications" ALTER COLUMN "role" SET DEFAULT 'contributor';
ALTER TABLE "ispy_guru_publications" ADD CONSTRAINT "ispy_guru_publications_role_check" CHECK ("role" IN ('editor', 'contributor'));

-- 3. Who set a guru's main publisher: NULL (unknown: set before this), 'staff' (a person), 'auto' (the auto-map job
--    from the guru's links) or 'curated' (the job's curated list). 'auto' and 'curated' show "Publisher set by
--    mapping: check" on the guru's profile until a person confirms it (then 'staff').
ALTER TABLE "ispy_gurus" ADD COLUMN IF NOT EXISTS "publisher_source" TEXT;
ALTER TABLE "ispy_gurus" DROP CONSTRAINT IF EXISTS "ispy_gurus_publisher_source_check";
ALTER TABLE "ispy_gurus" ADD CONSTRAINT "ispy_gurus_publisher_source_check" CHECK ("publisher_source" IS NULL OR "publisher_source" IN ('auto', 'curated', 'staff'));

-- A guru a person saved before this (Manage gurus' form always saves the publisher, set or cleared; a guru created
-- from the promo review list takes the publisher a person linked) keeps that choice: 'staff', so the auto-map job
-- leaves it alone. Profile edits (metadata via = 'profile') change only the name and aliases, so they do not count.
UPDATE "ispy_gurus" g SET "publisher_source" = 'staff'
WHERE g."publisher_source" IS NULL
  AND EXISTS (
    SELECT 1 FROM "platform_audit_logs" a
    WHERE a."action" IN ('ispy.guru.created', 'ispy.guru.updated') AND a."target_type" = 'ispy_guru'
      AND a."target_id" = g."id"::text
      AND COALESCE(a."metadata"->>'via', '') <> 'profile'
  );
