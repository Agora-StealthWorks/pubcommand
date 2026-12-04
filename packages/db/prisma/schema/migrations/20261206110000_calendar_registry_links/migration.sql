-- Calendar events and issues link the Publications registry by id (AGENTS.md "One record per real thing";
-- docs/DATA-MODEL.md "Calendar events and issues"). Additive:
--  * calendar_events.publication_id: the registry publication an event is for (optional).
--  * calendar_event_gurus: the registry gurus who host an event. calendar_events.hosts keeps only names that are not
--    (yet) a registry guru: guest hosts, or legacy text waiting on the "Needs linking" review list.
--  * calendar_issues.guru_id: the registry guru an issue is by. calendar_issues.writer keeps only a writer who is not a
--    registry guru (or legacy text waiting for review).
--  * calendar_issues.list_id: the registry list the issue mails to (optional). The issue's publication stays its
--    Publication Setup record (publication_code, kept in step by setup-sync); the registry publication is read through
--    ispy_publications.linked_calendar_publication_id.
--  * links_reviewed_at on both: an editor looked at the leftover text on the review list and kept it as typed.
--  * calendar_issues.ignored_publication_code: an editor ignored this unknown publication code on the review list
--    (the row stays hidden only while the issue still has that code).
-- Registry tables are platform-wide (no organization_id), so their links are plain foreign keys; the app only offers
-- and accepts the organization's own registry records. The guru link table is tied to its event's organization.

ALTER TABLE "calendar_events" ADD COLUMN "publication_id" UUID;
ALTER TABLE "calendar_events" ADD COLUMN "links_reviewed_at" TIMESTAMP(3);
ALTER TABLE "calendar_issues" ADD COLUMN "guru_id" UUID;
ALTER TABLE "calendar_issues" ADD COLUMN "list_id" UUID;
ALTER TABLE "calendar_issues" ADD COLUMN "links_reviewed_at" TIMESTAMP(3);
ALTER TABLE "calendar_issues" ADD COLUMN "ignored_publication_code" TEXT;

CREATE TABLE "calendar_event_gurus" (
    "event_id" UUID NOT NULL,
    "guru_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_event_gurus_pkey" PRIMARY KEY ("event_id", "guru_id")
);

CREATE INDEX "calendar_events_publication_id_idx" ON "calendar_events"("publication_id");
CREATE INDEX "calendar_issues_guru_id_idx" ON "calendar_issues"("guru_id");
CREATE INDEX "calendar_issues_list_id_idx" ON "calendar_issues"("list_id");
CREATE INDEX "calendar_event_gurus_organization_id_idx" ON "calendar_event_gurus"("organization_id");
CREATE INDEX "calendar_event_gurus_guru_id_idx" ON "calendar_event_gurus"("guru_id");
CREATE UNIQUE INDEX "calendar_events_id_organization_id_key" ON "calendar_events"("id", "organization_id");

ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "ispy_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_guru_id_fkey" FOREIGN KEY ("guru_id") REFERENCES "ispy_gurus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "ispy_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "calendar_event_gurus" ADD CONSTRAINT "calendar_event_gurus_guru_id_fkey" FOREIGN KEY ("guru_id") REFERENCES "ispy_gurus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_event_gurus" ADD CONSTRAINT "calendar_event_gurus_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Same-organization tie (foreign keys ignore row-level security): a link row has its event's organization.
ALTER TABLE "calendar_event_gurus" ADD CONSTRAINT "calendar_event_gurus_event_org_fkey" FOREIGN KEY ("event_id", "organization_id") REFERENCES "calendar_events"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['calendar_event_gurus']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- Backfill: resolve the free text to registry gurus, never creating one.
--  * An organization's own gurus: not ignored, and either under a live publisher linked to the organization, or linked
--    to a live publication of such a publisher that is not linked to another organization (the ownership rule of
--    features/agents/org-registry-tools.ts ownedWhere).
--  * A name matches a guru when it equals the guru's name or one of its aliases, compared case-insensitive with
--    accents (when unaccent is installed), punctuation and extra spaces ignored. Only a name matching exactly one of the organization's gurus is linked.
--  * Event hosts: each matched name becomes a calendar_event_gurus row (its position in the list is the order) and
--    leaves hosts. Issue writer: a matched writer becomes guru_id and writer is cleared (only when guru_id is empty).
--  * Unmatched or ambiguous names stay as they are; the Calendar's Setup → Needs linking list shows them.
-- Idempotent: a second run changes nothing. Returns the number of links made.
-- The same key as the app's normalizeName (features/promo-model/registry-core.ts): accents dropped (only when the
-- unaccent extension is already installed: this migration never creates an extension), lower case, & → and,
-- punctuation → spaces, a leading "the" dropped.
CREATE OR REPLACE FUNCTION public.calendar_name_key(value text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE v text := coalesce(value, '');
DECLARE accent_schema text;
BEGIN
  SELECT n.nspname INTO accent_schema
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'unaccent';
  IF accent_schema IS NOT NULL THEN
    EXECUTE format('SELECT %I.unaccent($1)', accent_schema) INTO v USING v;
  END IF;
  v := btrim(regexp_replace(replace(lower(v), '&', ' and '), '[^a-z0-9]+', ' ', 'g'));
  RETURN regexp_replace(v, '^the ', '');
END
$fn$;

CREATE OR REPLACE FUNCTION public.calendar_registry_link_records() RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE linked_hosts integer;
DECLARE linked_writers integer;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  DROP TABLE IF EXISTS pg_temp.calendar_guru_keys;
  CREATE TEMP TABLE calendar_guru_keys AS
  WITH own AS (
    SELECT DISTINCT o.id AS organization_id, g.id AS guru_id, g.name, g.aliases
    FROM organizations o
    JOIN ispy_gurus g ON g.is_ignored = false
    WHERE EXISTS (
        SELECT 1 FROM ispy_publishers p
        WHERE p.id = g.publisher_id AND p.linked_organization_id = o.id AND p.deleted_at IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM ispy_guru_publications gp
        JOIN ispy_publications pub ON pub.id = gp.publication_id AND pub.deleted_at IS NULL
        JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
        WHERE gp.guru_id = g.id
          AND pp.linked_organization_id = o.id
          AND (pub.linked_organization_id IS NULL OR pub.linked_organization_id = o.id)
      )
  )
  SELECT DISTINCT own.organization_id, own.guru_id, public.calendar_name_key(n) AS key
  FROM own CROSS JOIN LATERAL unnest(array_prepend(own.name, own.aliases)) AS n
  WHERE public.calendar_name_key(n) <> '';

  WITH names AS (
    SELECT e.id AS event_id, e.organization_id, h.name, h.ord
    FROM calendar_events e
    CROSS JOIN LATERAL unnest(e.hosts) WITH ORDINALITY AS h(name, ord)
    WHERE cardinality(e.hosts) > 0
  ),
  matches AS (
    SELECT n.event_id, n.organization_id, n.ord, min(k.guru_id::text)::uuid AS guru_id, count(DISTINCT k.guru_id) AS cnt
    FROM names n
    JOIN calendar_guru_keys k ON k.organization_id = n.organization_id AND k.key = public.calendar_name_key(n.name)
    GROUP BY n.event_id, n.organization_id, n.ord
  ),
  unique_matches AS (
    SELECT * FROM matches WHERE cnt = 1
  ),
  ins AS (
    INSERT INTO calendar_event_gurus (event_id, guru_id, organization_id, sort_order, created_at)
    SELECT DISTINCT ON (event_id, guru_id) event_id, guru_id, organization_id, (ord - 1)::int, now()
    FROM unique_matches
    ORDER BY event_id, guru_id, ord
    ON CONFLICT ("event_id", "guru_id") DO NOTHING
    RETURNING 1
  ),
  upd AS (
    UPDATE calendar_events e
    SET hosts = ARRAY(
      SELECT h.name FROM unnest(e.hosts) WITH ORDINALITY AS h(name, ord)
      WHERE NOT EXISTS (SELECT 1 FROM unique_matches u WHERE u.event_id = e.id AND u.ord = h.ord)
      ORDER BY h.ord
    )
    WHERE e.id IN (SELECT event_id FROM unique_matches)
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM ins) + 0 * (SELECT count(*) FROM upd) INTO linked_hosts;

  WITH matches AS (
    SELECT i.id AS issue_id, min(k.guru_id::text)::uuid AS guru_id, count(DISTINCT k.guru_id) AS cnt
    FROM calendar_issues i
    JOIN calendar_guru_keys k ON k.organization_id = i.organization_id AND k.key = public.calendar_name_key(i.writer)
    WHERE i.guru_id IS NULL AND i.writer IS NOT NULL AND btrim(i.writer) <> ''
    GROUP BY i.id
  ),
  upd AS (
    UPDATE calendar_issues i SET guru_id = m.guru_id, writer = NULL
    FROM matches m
    WHERE i.id = m.issue_id AND m.cnt = 1
    RETURNING 1
  )
  SELECT count(*) INTO linked_writers FROM upd;

  DROP TABLE IF EXISTS pg_temp.calendar_guru_keys;
  RETURN linked_hosts + linked_writers;
END
$fn$;

SELECT public.calendar_registry_link_records();
