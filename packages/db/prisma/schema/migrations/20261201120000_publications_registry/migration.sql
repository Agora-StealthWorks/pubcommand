-- Publications registry: one record per real thing (AGENTS.md "One record per real thing", docs/DATA-MODEL.md).
-- The iSpy registry (ispy_publishers / ispy_publications / ispy_gurus) is the single source of truth for publishers,
-- publications and gurus. Promos reference it by id; their old free-text columns (publisher, product, gurus) stay as
-- legacy input only, resolved to the registry by the promo-model.link-registry job.
-- Additive and idempotent: every statement can run twice.

-- 1. Publications get their pub code and their funnel (front-end or back-end).
ALTER TABLE "ispy_publications" ADD COLUMN IF NOT EXISTS "code" TEXT;
ALTER TABLE "ispy_publications" ADD COLUMN IF NOT EXISTS "funnel" TEXT;
ALTER TABLE "ispy_publications" DROP CONSTRAINT IF EXISTS "ispy_publications_code_check";
ALTER TABLE "ispy_publications" ADD CONSTRAINT "ispy_publications_code_check" CHECK ("code" IS NULL OR "code" ~ '^[A-Z0-9]{1,20}$');
ALTER TABLE "ispy_publications" DROP CONSTRAINT IF EXISTS "ispy_publications_funnel_check";
ALTER TABLE "ispy_publications" ADD CONSTRAINT "ispy_publications_funnel_check" CHECK ("funnel" IS NULL OR "funnel" IN ('front_end', 'back_end'));
-- Unique per publisher when set (removed publications do not hold a code).
CREATE UNIQUE INDEX IF NOT EXISTS "ispy_publications_publisher_id_code_key" ON "ispy_publications"("publisher_id", "code") WHERE "code" IS NOT NULL AND "deleted_at" IS NULL;
CREATE INDEX IF NOT EXISTS "ispy_publications_code_idx" ON "ispy_publications"("code");

-- Code backfill: the linked Publication Setup record's code, else the most common editorial pub code of its lists.
-- Only where empty, and only the first publication of a publisher that would take a code.
WITH candidates AS (
  SELECT p.id, p.publisher_id, p.created_at,
    COALESCE(
      NULLIF(regexp_replace(upper(c.code), '[^A-Z0-9]', '', 'g'), ''),
      (SELECT NULLIF(regexp_replace(upper(mode() WITHIN GROUP (ORDER BY l.editorial_pub_code)), '[^A-Z0-9]', '', 'g'), '')
         FROM ispy_lists l
        WHERE l.publication_id = p.id AND l.deleted_at IS NULL AND COALESCE(trim(l.editorial_pub_code), '') <> '')
    ) AS code
  FROM ispy_publications p
  LEFT JOIN calendar_publications c ON c.id = p.linked_calendar_publication_id
  WHERE p.code IS NULL AND p.deleted_at IS NULL
), ranked AS (
  SELECT c.*, row_number() OVER (PARTITION BY c.publisher_id, c.code ORDER BY c.created_at, c.id) AS rn
  FROM candidates c
  WHERE c.code IS NOT NULL AND length(c.code) <= 20
)
UPDATE ispy_publications p SET code = r.code
FROM ranked r
WHERE p.id = r.id AND r.rn = 1
  AND NOT EXISTS (SELECT 1 FROM ispy_publications o WHERE o.publisher_id = r.publisher_id AND o.code = r.code AND o.deleted_at IS NULL);

-- Funnel backfill 1: the linked Publication Setup record's tier (or the free-newsletter type).
UPDATE ispy_publications p SET funnel = CASE
    WHEN lower(trim(COALESCE(c.pub_type, ''))) = 'free newsletter' THEN 'front_end'
    WHEN lower(trim(COALESCE(c.tier, ''))) IN ('free', 'free / lead gen', 'front-end') THEN 'front_end'
    WHEN lower(trim(COALESCE(c.tier, ''))) IN ('mid-tier', 'back-end', 'high-ticket', 'lifetime') THEN 'back_end'
  END
FROM calendar_publications c
WHERE c.id = p.linked_calendar_publication_id AND p.funnel IS NULL
  AND (lower(trim(COALESCE(c.pub_type, ''))) = 'free newsletter'
    OR lower(trim(COALESCE(c.tier, ''))) IN ('free', 'free / lead gen', 'front-end', 'mid-tier', 'back-end', 'high-ticket', 'lifetime'));

-- Funnel backfill 2: the majority Reporting pub_type (Front-End / Back-End) of sales whose creative codes start with
-- the publication's code. A tie leaves it empty. Codes shorter than 3 characters are skipped (too broad). A code
-- that two publishers share counts the same sales for both.
WITH sales AS (
  SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key,
    CASE WHEN lower(regexp_replace(pub_type, '[^A-Za-z]', '', 'g')) = 'frontend' THEN 'front_end' ELSE 'back_end' END AS funnel,
    count(*) AS n
  FROM sales_records
  WHERE lower(regexp_replace(pub_type, '[^A-Za-z]', '', 'g')) IN ('frontend', 'backend') AND creative_code <> ''
  GROUP BY 1, 2
), votes AS (
  SELECT p.id, s.funnel, sum(s.n) AS n
  FROM ispy_publications p JOIN sales s ON length(p.code) >= 3 AND left(s.code_key, length(p.code)) = p.code
  WHERE p.funnel IS NULL AND p.code IS NOT NULL AND p.deleted_at IS NULL
  GROUP BY 1, 2
), winners AS (
  SELECT v.id, v.funnel FROM votes v
  WHERE v.n > COALESCE((SELECT max(o.n) FROM votes o WHERE o.id = v.id AND o.funnel <> v.funnel), 0)
)
UPDATE ispy_publications p SET funnel = w.funnel FROM winners w WHERE p.id = w.id AND p.funnel IS NULL;

-- 2. Promos link to the registry. The text columns stay as legacy input.
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "publisher_ref_id" UUID;
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "publication_ref_id" UUID;
-- 'staff' once a person set or cleared the links on the promo: the job never changes them after that.
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "registry_link_source" TEXT;
-- Where promos.bucket came from: staff (an explicit override) | publication (its publication's funnel) |
-- promo_type (the Analyzer's promo type) | jev (Jev's guess, last resort).
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "bucket_source" TEXT;
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_registry_link_source_check";
ALTER TABLE "promos" ADD CONSTRAINT "promos_registry_link_source_check" CHECK ("registry_link_source" IS NULL OR "registry_link_source" IN ('auto', 'staff'));
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_bucket_source_check";
ALTER TABLE "promos" ADD CONSTRAINT "promos_bucket_source_check" CHECK ("bucket_source" IS NULL OR "bucket_source" IN ('staff', 'publication', 'promo_type', 'jev'));
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_publisher_ref_id_fkey";
ALTER TABLE "promos" ADD CONSTRAINT "promos_publisher_ref_id_fkey" FOREIGN KEY ("publisher_ref_id") REFERENCES "ispy_publishers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_publication_ref_id_fkey";
ALTER TABLE "promos" ADD CONSTRAINT "promos_publication_ref_id_fkey" FOREIGN KEY ("publication_ref_id") REFERENCES "ispy_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "promos_publisher_ref_id_idx" ON "promos"("publisher_ref_id");
CREATE INDEX IF NOT EXISTS "promos_publication_ref_id_idx" ON "promos"("publication_ref_id");

-- Bucket source of buckets already stored: Jev's or staff's (newest audit entry wins), else the promo type, else staff.
WITH marks AS (
  SELECT DISTINCT ON (a.target_id) a.target_id,
    CASE WHEN a.action = 'promo.bucket_set' THEN 'jev' ELSE 'staff' END AS source
  FROM audit_logs a
  WHERE a.target_type = 'promo' AND ((a.action = 'promo.bucket_set' AND a.metadata->>'source' = 'jev')
     OR (a.action = 'promo.model_fields.updated' AND a.metadata->'fields' ? 'bucket'))
  ORDER BY a.target_id, a.created_at DESC
)
UPDATE promos p SET bucket_source = m.source FROM marks m
WHERE m.target_id = p.id::text AND p.bucket IS NOT NULL AND p.bucket_source IS NULL;
UPDATE promos SET bucket_source = CASE
    WHEN bucket = 'front_end' AND lower(regexp_replace(COALESCE(promo_type, ''), '[^A-Za-z]', '', 'g')) LIKE 'frontend%' THEN 'promo_type'
    WHEN bucket = 'back_end' AND (lower(regexp_replace(COALESCE(promo_type, ''), '[^A-Za-z]', '', 'g')) LIKE 'backend%' OR lower(COALESCE(promo_type, '')) LIKE '%mega%') THEN 'promo_type'
    ELSE 'staff'
  END
WHERE bucket IS NOT NULL AND bucket_source IS NULL;

-- 3. A promo's gurus (and copywriters), from the registry. Organization table: tenant RLS like promo_codes.
CREATE TABLE IF NOT EXISTS "promo_gurus" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "promo_id" UUID NOT NULL,
    "guru_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'guru',
    "source" TEXT NOT NULL DEFAULT 'auto',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promo_gurus_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promo_gurus_role_check" CHECK ("role" IN ('guru', 'copywriter')),
    CONSTRAINT "promo_gurus_source_check" CHECK ("source" IN ('auto', 'staff'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "promo_gurus_promo_id_guru_id_key" ON "promo_gurus"("promo_id", "guru_id");
CREATE INDEX IF NOT EXISTS "promo_gurus_guru_id_idx" ON "promo_gurus"("guru_id");
CREATE INDEX IF NOT EXISTS "promo_gurus_organization_id_idx" ON "promo_gurus"("organization_id");
ALTER TABLE "promo_gurus" DROP CONSTRAINT IF EXISTS "promo_gurus_organization_id_fkey";
ALTER TABLE "promo_gurus" ADD CONSTRAINT "promo_gurus_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_gurus" DROP CONSTRAINT IF EXISTS "promo_gurus_promo_id_fkey";
ALTER TABLE "promo_gurus" ADD CONSTRAINT "promo_gurus_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_gurus" DROP CONSTRAINT IF EXISTS "promo_gurus_guru_id_fkey";
ALTER TABLE "promo_gurus" ADD CONSTRAINT "promo_gurus_guru_id_fkey" FOREIGN KEY ("guru_id") REFERENCES "ispy_gurus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_gurus" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promo_gurus" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "promo_gurus";
CREATE POLICY tenant_isolation ON "promo_gurus"
  USING (public.bypass_rls() OR organization_id = public.current_org_id())
  WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());

-- 4. Promo text that did not resolve to one registry record (unmatched or ambiguous): the console's review list
-- (Publications → Unlinked promo fields). Platform table: rows span organizations.
CREATE TABLE IF NOT EXISTS "registry_link_reviews" (
    "id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "promo_id" UUID NOT NULL,
    "org_id" UUID,
    "raw_text" TEXT NOT NULL,
    "candidates" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'open',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "registry_link_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "registry_link_reviews_entity_type_check" CHECK ("entity_type" IN ('publisher', 'publication', 'guru')),
    CONSTRAINT "registry_link_reviews_status_check" CHECK ("status" IN ('open', 'linked', 'dismissed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "registry_link_reviews_promo_id_entity_type_raw_text_key" ON "registry_link_reviews"("promo_id", "entity_type", "raw_text");
CREATE INDEX IF NOT EXISTS "registry_link_reviews_status_entity_type_idx" ON "registry_link_reviews"("status", "entity_type");
ALTER TABLE "registry_link_reviews" DROP CONSTRAINT IF EXISTS "registry_link_reviews_promo_id_fkey";
ALTER TABLE "registry_link_reviews" ADD CONSTRAINT "registry_link_reviews_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "registry_link_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "registry_link_reviews" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "registry_link_reviews";
CREATE POLICY platform_only ON "registry_link_reviews" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
