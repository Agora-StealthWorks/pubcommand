-- Calendar promos link their publication and editors to Publication Setup records by id
-- (docs/DATA-MODEL.md: one record per real thing). Additive: calendar_promos.product stays as the
-- cache of the linked record's code (or the legacy text when unlinked); calendar_promos.gurus keeps
-- only the legacy names that matched no editor.

-- AlterTable
ALTER TABLE "calendar_promos" ADD COLUMN "calendar_publication_id" UUID;

-- CreateTable
CREATE TABLE "calendar_promo_editors" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_promo_id" UUID NOT NULL,
    "editor_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_promo_editors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_promos_calendar_publication_id_idx" ON "calendar_promos"("calendar_publication_id");

-- CreateIndex
CREATE INDEX "calendar_promo_editors_organization_id_editor_id_idx" ON "calendar_promo_editors"("organization_id", "editor_id");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_promo_editors_calendar_promo_id_editor_id_key" ON "calendar_promo_editors"("calendar_promo_id", "editor_id");

-- AddForeignKey
ALTER TABLE "calendar_promos" ADD CONSTRAINT "calendar_promos_calendar_publication_id_fkey" FOREIGN KEY ("calendar_publication_id") REFERENCES "calendar_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_promo_editors" ADD CONSTRAINT "calendar_promo_editors_calendar_promo_id_fkey" FOREIGN KEY ("calendar_promo_id") REFERENCES "calendar_promos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_promo_editors" ADD CONSTRAINT "calendar_promo_editors_editor_id_fkey" FOREIGN KEY ("editor_id") REFERENCES "pubsetup_editors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant foreign key (same pattern as neighbouring calendar tables).
ALTER TABLE "calendar_promo_editors" ADD CONSTRAINT "calendar_promo_editors_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['calendar_promo_editors']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- Backfill: resolve the free text to the records, never creating one.
--  * Publication: the promo's product text, trimmed and upper-cased, equal to the code of exactly one
--    live (not deleted) Publication Setup record of the promo's organization and brand. 0 or more than
--    one match leaves the link empty and the text as it is.
--  * Editors: each name in gurus, compared trimmed and case-insensitive with the live editors of the
--    promo's organization and brand; only a name matching exactly one editor is linked, and it is then
--    removed from gurus (the editor record owns the name). Unmatched names stay in gurus.
-- Idempotent: promos already linked are skipped; a second run changes nothing.
CREATE OR REPLACE FUNCTION public.calendar_promos_link_records() RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE linked_pubs integer;
DECLARE linked_editors integer;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  WITH matches AS (
    SELECT c.id AS promo_id, min(p.id::text)::uuid AS publication_id, min(p.code) AS code, count(*) AS n
    FROM calendar_promos c
    JOIN calendar_publications p
      ON p.organization_id = c.organization_id
     AND p.brand_id = c.brand_id
     AND p.deleted_at IS NULL
     AND upper(btrim(p.code)) = upper(btrim(c.product))
    WHERE c.calendar_publication_id IS NULL
      AND c.product IS NOT NULL
      AND btrim(c.product) <> ''
    GROUP BY c.id
  ),
  upd AS (
    UPDATE calendar_promos c SET calendar_publication_id = m.publication_id, product = m.code
    FROM matches m
    WHERE c.id = m.promo_id AND m.n = 1
    RETURNING 1
  )
  SELECT count(*) INTO linked_pubs FROM upd;

  WITH names AS (
    SELECT c.id AS promo_id, c.organization_id, g.name, g.ord
    FROM calendar_promos c
    CROSS JOIN LATERAL unnest(c.gurus) WITH ORDINALITY AS g(name, ord)
    WHERE cardinality(c.gurus) > 0
  ),
  matches AS (
    SELECT n.promo_id, n.organization_id, n.name, n.ord, min(e.id::text)::uuid AS editor_id, count(*) AS cnt
    FROM names n
    JOIN calendar_promos c ON c.id = n.promo_id
    JOIN pubsetup_editors e
      ON e.organization_id = c.organization_id
     AND e.brand_id = c.brand_id
     AND e.deleted_at IS NULL
     AND lower(btrim(e.name)) = lower(btrim(n.name))
    GROUP BY n.promo_id, n.organization_id, n.name, n.ord
  ),
  unique_matches AS (
    SELECT * FROM matches WHERE cnt = 1
  ),
  ins AS (
    INSERT INTO calendar_promo_editors (id, organization_id, calendar_promo_id, editor_id, sort_order, created_at)
    SELECT DISTINCT ON (promo_id, editor_id) gen_random_uuid(), organization_id, promo_id, editor_id, (ord - 1)::int, now()
    FROM unique_matches
    ORDER BY promo_id, editor_id, ord
    ON CONFLICT ("calendar_promo_id", "editor_id") DO NOTHING
    RETURNING 1
  ),
  upd AS (
    UPDATE calendar_promos c
    SET gurus = ARRAY(
      SELECT g.name FROM unnest(c.gurus) WITH ORDINALITY AS g(name, ord)
      WHERE NOT EXISTS (SELECT 1 FROM unique_matches u WHERE u.promo_id = c.id AND u.ord = g.ord)
      ORDER BY g.ord
    )
    WHERE c.id IN (SELECT promo_id FROM unique_matches)
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM ins) + 0 * (SELECT count(*) FROM upd) INTO linked_editors;

  RETURN linked_pubs + linked_editors;
END
$fn$;

SELECT public.calendar_promos_link_records();
