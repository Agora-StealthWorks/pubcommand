-- Calendar redo, step 3: Settings → Calendar by brand, and the switch-over from calendar_promos to promo projects
-- (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools", modules/editorial/README.md).

-- ── Promo project stages per brand ────────────────────────────────────────────────────────────────────────────
-- brand_id NULL = the organization default list. A brand with rows of its own uses only those (never mixed).
ALTER TABLE "promo_project_stages" ADD COLUMN "brand_id" UUID;
ALTER TABLE "promo_project_stages" ADD CONSTRAINT "promo_project_stages_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "promo_project_stages_organization_id_name_key";
DROP INDEX IF EXISTS "promo_project_stages_one_launch";
DROP INDEX IF EXISTS "promo_project_stages_organization_id_sort_order_idx";
-- Unique names per list; one launch stage per list.
CREATE UNIQUE INDEX "promo_project_stages_default_name_key" ON "promo_project_stages"("organization_id", "name") WHERE "brand_id" IS NULL;
CREATE UNIQUE INDEX "promo_project_stages_brand_name_key" ON "promo_project_stages"("organization_id", "brand_id", "name") WHERE "brand_id" IS NOT NULL;
CREATE UNIQUE INDEX "promo_project_stages_default_one_launch" ON "promo_project_stages"("organization_id") WHERE "is_launch" AND "brand_id" IS NULL;
CREATE UNIQUE INDEX "promo_project_stages_brand_one_launch" ON "promo_project_stages"("organization_id", "brand_id") WHERE "is_launch" AND "brand_id" IS NOT NULL;
CREATE INDEX "promo_project_stages_organization_id_brand_id_sort_order_idx" ON "promo_project_stages"("organization_id", "brand_id", "sort_order");

-- A removed brand takes its own stages and (through its promos) its projects in the same statement: check the
-- project → stage links at the end of the statement (NO ACTION), not row by row (RESTRICT).
ALTER TABLE "promo_projects" DROP CONSTRAINT "promo_projects_stage_id_fkey";
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "promo_project_stages"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "promo_projects" DROP CONSTRAINT "promo_projects_stage_org_fkey";
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_stage_org_fkey" FOREIGN KEY ("stage_id", "organization_id") REFERENCES "promo_project_stages"("id", "organization_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- The organization default list (brand_id NULL), added only when the organization has no default list yet.
CREATE OR REPLACE FUNCTION public.promo_project_stages_seed(org uuid) RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE added integer;
BEGIN
  IF EXISTS (SELECT 1 FROM promo_project_stages WHERE organization_id = org AND brand_id IS NULL) THEN
    RETURN 0;
  END IF;
  INSERT INTO promo_project_stages (id, organization_id, brand_id, name, color, sort_order, is_launch, opens_copy, is_closed, auto_analyze, updated_at)
  SELECT gen_random_uuid(), org, NULL, s.name, s.color, s.ord, s.launch, s.opens, s.closed, false, CURRENT_TIMESTAMP
  FROM (VALUES
    ('Idea',          '#9ca3af', 0, false, false, false),
    ('Committed',     '#6366f1', 1, false, false, false),
    ('Copy platform', '#0ea5e9', 2, false, false, false),
    ('Writing',       '#14b8a6', 3, false, false, false),
    ('CUB',           '#f59e0b', 4, false, true,  false),
    ('Legal',         '#f97316', 5, false, false, false),
    ('Production',    '#8b5cf6', 6, false, false, false),
    ('Complete',      '#22c55e', 7, true,  false, true),
    ('Tabled',        '#a8a29e', 8, false, false, true),
    ('Cancelled',     '#ef4444', 9, false, false, true)
  ) AS s(name, color, ord, launch, opens, closed)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  RETURN added;
END
$fn$;

-- ── Copy platform email: organization default (brand_id NULL) and per brand ───────────────────────────────────
ALTER TABLE "calendar_email_templates" ALTER COLUMN "brand_id" DROP NOT NULL;
CREATE UNIQUE INDEX "calendar_email_templates_default_kind_key" ON "calendar_email_templates"("organization_id", "kind") WHERE "brand_id" IS NULL;

-- ── CUB rounds link to the promo project too (like events and issues) ─────────────────────────────────────────
ALTER TABLE "calendar_cub_rounds" ADD COLUMN "promo_project_id" UUID;
CREATE INDEX "calendar_cub_rounds_promo_project_id_idx" ON "calendar_cub_rounds"("promo_project_id");
ALTER TABLE "calendar_cub_rounds" ADD CONSTRAINT "calendar_cub_rounds_promo_project_org_fkey" FOREIGN KEY ("promo_project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE SET NULL ("promo_project_id") ON UPDATE NO ACTION;

-- ── The switch-over: every live calendar promo becomes one promo project ─────────────────────────────────────
-- Idempotent (a calendar promo that already has a project is skipped). Returns how many projects it made.
-- Its promo is the Promo Analyzer promo it was copied from (legacy_promo_id) when that still exists and has no
-- project, else the one promo of the same brand with the same title (and publication, when it has one) and no project;
-- otherwise a new promos row: live when the calendar promo launched (launched/live/complete, the launch stage, or a
-- past launch date in an open stage past Idea), else a draft (own organization only). Several title matches, or one in
-- another brand: none is linked (noted; "already launched" when it sits at the launch stage). A project whose brand
-- differs from the calendar promo's gets a note. Publication: its Publication Setup record's one registry publication.
-- Editors → registry gurus (pubsetup_editors.ispy_guru_id); copywriter names → members with that exact name. Stage: the
-- same name in the brand's list (brand's own list, else the organization default); otherwise the first open stage,
-- with the old stage and any unmatched names kept in the project's history. Events, issues and CUB rounds linked
-- to the calendar promo get the project link.
CREATE OR REPLACE FUNCTION public.promo_projects_from_calendar(org uuid) RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
  cp record;
  made integer := 0;
  v_promo_id uuid;
  v_brand_id uuid;
  v_project_id uuid;
  v_stage_id uuid;
  v_stage_name text;
  v_pub_id uuid;
  v_publisher_id uuid;
  v_live boolean;
  v_has_own boolean;
  v_owner uuid;
  v_notes text[];
  v_writer text;
  v_user uuid;
  v_ambiguous boolean;
  v_matches integer;
  v_match_id uuid;
  v_match_brand uuid;
  v_elsewhere integer;
  v_first_stage uuid;
  v_stage_launch boolean;
  v_stage_closed boolean;
BEGIN
  PERFORM public.promo_project_stages_seed(org);
  FOR cp IN
    SELECT c.* FROM calendar_promos c
    WHERE c.organization_id = org AND c.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM promo_projects pp WHERE pp.legacy_calendar_promo_id = c.id)
    ORDER BY c.created_at
  LOOP
    v_notes := ARRAY[]::text[];
    v_promo_id := NULL;
    v_brand_id := cp.brand_id;
    v_ambiguous := false;

    -- Its publication: the one registry publication linked to its Publication Setup record.
    v_pub_id := NULL;
    v_publisher_id := NULL;
    IF cp.calendar_publication_id IS NOT NULL THEN
      SELECT ip.id, ip.publisher_id INTO v_pub_id, v_publisher_id FROM ispy_publications ip
      WHERE ip.linked_calendar_publication_id = cp.calendar_publication_id AND ip.deleted_at IS NULL
      ORDER BY ip.created_at LIMIT 1;
    END IF;

    -- The Promo Analyzer promo it came from, when it is still there and has no project yet (no duplicate promo).
    IF cp.legacy_promo_id IS NOT NULL THEN
      -- draft-promos: the switch-over links a calendar promo to the promo it was copied from, whatever its lifecycle.
      SELECT p.id, p.brand_id INTO v_promo_id, v_brand_id FROM promos p
      WHERE p.id = cp.legacy_promo_id AND p.organization_id = org AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM promo_projects pp WHERE pp.promo_id = p.id);
      IF v_promo_id IS NULL THEN v_brand_id := cp.brand_id; END IF;
    END IF;

    -- Otherwise the one promo of the same brand with the same title (trimmed, any case), and the same publication
    -- when it has one, that has no project yet. Several such promos, or one with that title in another brand: link
    -- none (a person picks), note it below, and give the project a draft promo of its own.
    v_matches := 0;
    v_elsewhere := 0;
    IF v_promo_id IS NULL THEN
      -- draft-promos: "does a promo already exist for this calendar promo" includes drafts.
      SELECT count(*), (array_agg(p.id ORDER BY p.created_at))[1], (array_agg(p.brand_id ORDER BY p.created_at))[1]
      INTO v_matches, v_match_id, v_match_brand
      FROM promos p
      WHERE p.organization_id = org AND p.deleted_at IS NULL AND p.brand_id = cp.brand_id
        AND lower(trim(p.title)) = lower(trim(cp.name))
        AND (v_pub_id IS NULL OR p.publication_ref_id = v_pub_id)
        AND NOT EXISTS (SELECT 1 FROM promo_projects pp WHERE pp.promo_id = p.id);
      -- draft-promos: the same lookup in the organization's other brands.
      SELECT count(*) INTO v_elsewhere
      FROM promos p
      WHERE p.organization_id = org AND p.deleted_at IS NULL AND p.brand_id <> cp.brand_id
        AND lower(trim(p.title)) = lower(trim(cp.name))
        AND (v_pub_id IS NULL OR p.publication_ref_id = v_pub_id)
        AND NOT EXISTS (SELECT 1 FROM promo_projects pp WHERE pp.promo_id = p.id);
      IF v_matches = 1 AND v_elsewhere = 0 THEN
        v_promo_id := v_match_id;
        v_brand_id := v_match_brand;
        v_notes := v_notes || 'Linked to the existing promo with the same title.'::text;
      ELSIF v_matches + v_elsewhere > 0 THEN
        v_ambiguous := true;
      END IF;
    END IF;
    IF v_brand_id IS DISTINCT FROM cp.brand_id THEN
      v_notes := v_notes || 'The promo it came from is in another brand, so this project is in that brand.'::text;
    END IF;

    -- The stage, by name, in the brand's effective list.
    v_has_own := EXISTS (SELECT 1 FROM promo_project_stages s WHERE s.organization_id = org AND s.brand_id = v_brand_id);
    v_first_stage := (SELECT s.id FROM promo_project_stages s
                      WHERE s.organization_id = org AND s.brand_id IS NOT DISTINCT FROM (CASE WHEN v_has_own THEN v_brand_id END)
                      ORDER BY s.sort_order LIMIT 1);
    v_stage_id := NULL;
    SELECT s.id, s.name, s.is_launch, s.is_closed INTO v_stage_id, v_stage_name, v_stage_launch, v_stage_closed FROM promo_project_stages s
    WHERE s.organization_id = org AND s.brand_id IS NOT DISTINCT FROM (CASE WHEN v_has_own THEN v_brand_id END)
      AND (lower(trim(s.name)) = lower(trim(cp.stage))
           OR (lower(trim(cp.stage)) = 'canceled' AND lower(s.name) = 'cancelled')
           OR (lower(trim(cp.stage)) IN ('launched', 'live') AND s.is_launch))
    ORDER BY (lower(trim(s.name)) = lower(trim(cp.stage))) DESC, s.sort_order
    LIMIT 1;
    IF v_stage_id IS NULL THEN
      SELECT s.id, s.name, s.is_launch, s.is_closed INTO v_stage_id, v_stage_name, v_stage_launch, v_stage_closed FROM promo_project_stages s
      WHERE s.organization_id = org AND s.brand_id IS NOT DISTINCT FROM (CASE WHEN v_has_own THEN v_brand_id END) AND NOT s.is_closed
      ORDER BY s.sort_order LIMIT 1;
      IF v_stage_id IS NULL THEN CONTINUE; END IF;
      v_notes := v_notes || format('The old Calendar stage was "%s".', cp.stage);
    END IF;

    IF v_ambiguous THEN
      v_notes := v_notes || format('%s%s promo(s) called "%s" already exist%s: none was linked. %s',
        CASE WHEN v_stage_launch OR lower(trim(cp.stage)) IN ('launched', 'live', 'complete', 'completed') THEN 'Already launched: pick the matching promo. ' ELSE '' END,
        v_matches + v_elsewhere, cp.name,
        CASE WHEN v_elsewhere > 0 THEN ' (some in another brand)' ELSE '' END,
        CASE WHEN v_stage_launch OR lower(trim(cp.stage)) IN ('launched', 'live', 'complete', 'completed') THEN '' ELSE 'Pick the right one before launch.' END);
    END IF;

    IF v_promo_id IS NULL THEN
      -- Live only when it launched: a launched, live or complete stage, the list's launch stage, or a launch date that
      -- has passed while the promo is in an open stage past Idea. Cancelled, tabled and idea promos stay drafts.
      v_live := NOT v_ambiguous AND (
        lower(trim(cp.stage)) IN ('launched', 'live', 'complete', 'completed')
        OR v_stage_launch
        OR (cp.launch_date IS NOT NULL AND cp.launch_date < CURRENT_DATE AND NOT v_stage_closed AND v_stage_id <> v_first_stage));
      v_promo_id := gen_random_uuid();
      INSERT INTO promos (id, organization_id, brand_id, title, ownership, source, uploaded_by_id, publication_ref_id, publisher_ref_id,
                          registry_link_source, lifecycle, visibility, visibility_source, created_at, updated_at)
      VALUES (v_promo_id, org, cp.brand_id, cp.name, 'internal', 'calendar', NULL, v_pub_id, v_publisher_id,
              CASE WHEN v_pub_id IS NOT NULL THEN 'auto' END,
              CASE WHEN v_live THEN 'live' ELSE 'draft' END,
              CASE WHEN v_live THEN NULL ELSE 'organization' END,
              CASE WHEN v_live THEN 'default' ELSE 'draft' END,
              cp.created_at, CURRENT_TIMESTAMP);
      -- Editors → their registry gurus.
      INSERT INTO promo_gurus (id, organization_id, promo_id, guru_id, role, source)
      SELECT gen_random_uuid(), org, v_promo_id, e.ispy_guru_id, 'guru', 'auto'
      FROM calendar_promo_editors l JOIN pubsetup_editors e ON e.id = l.editor_id
      WHERE l.calendar_promo_id = cp.id AND e.ispy_guru_id IS NOT NULL
      ON CONFLICT DO NOTHING;
      IF cp.calendar_publication_id IS NOT NULL AND v_pub_id IS NULL THEN
        v_notes := v_notes || 'Its Publication Setup record is not linked to a publication in the registry yet.'::text;
      END IF;
      IF cardinality(cp.gurus) > 0 THEN
        v_notes := v_notes || format('Gurus typed on the old Calendar promo: %s.', array_to_string(cp.gurus, ', '));
      END IF;
    END IF;

    v_owner := (SELECT u.id FROM users u WHERE u.id = cp.created_by_id);
    v_project_id := gen_random_uuid();
    INSERT INTO promo_projects (id, organization_id, brand_id, promo_id, stage_id, stage_changed_at, owner_id, format, targeted_date,
                                launch_date, launch_estimated, hotlist_page_url, promo_file_url, copy_platform_url, notes,
                                launch_event_id, launch_event_created, legacy_calendar_promo_id, created_by_id, updated_by_id,
                                created_at, updated_at)
    VALUES (v_project_id, org, v_brand_id, v_promo_id, v_stage_id, cp.updated_at, v_owner, cp.format, cp.targeted_date,
            cp.launch_date, cp.launch_estimated, cp.hotlist_page_url, cp.promo_file_url, cp.copy_platform_url, cp.notes,
            cp.launch_event_id, cp.launch_event_created, cp.id, cp.created_by_id, cp.updated_by_id,
            cp.created_at, CURRENT_TIMESTAMP);

    -- Copywriters: members with exactly that name; other names stay in the history.
    FOREACH v_writer IN ARRAY COALESCE(cp.writers, ARRAY[]::text[]) LOOP
      v_user := (SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id AND m.organization_id = org
                 WHERE lower(trim(u.name)) = lower(trim(v_writer)) LIMIT 1);
      IF v_user IS NULL THEN
        v_notes := v_notes || format('Copywriter "%s" is not a member of this organization.', v_writer);
      ELSE
        INSERT INTO promo_project_people (id, organization_id, project_id, user_id, role)
        VALUES (gen_random_uuid(), org, v_project_id, v_user, 'copywriter')
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;

    -- History: the calendar promo's own, then where it came from.
    INSERT INTO promo_project_activity (id, organization_id, project_id, kind, field, from_value, to_value, note, actor_id, created_at)
    SELECT gen_random_uuid(), org, v_project_id,
           CASE a.kind WHEN 'stage' THEN 'stage_changed' WHEN 'created' THEN 'created' ELSE 'updated' END,
           a.field, a.from_value, a.to_value, a.note, a.actor_id, a.created_at
    FROM calendar_promo_activity a WHERE a.promo_id = cp.id;
    INSERT INTO promo_project_activity (id, organization_id, project_id, kind, to_value, note)
    VALUES (gen_random_uuid(), org, v_project_id, 'imported', v_stage_name,
            array_to_string(ARRAY['Moved here from the old Calendar promo list.'] || v_notes, ' '));

    UPDATE calendar_events SET promo_project_id = v_project_id WHERE organization_id = org AND calendar_promo_id = cp.id AND promo_project_id IS NULL;
    UPDATE calendar_issues SET promo_project_id = v_project_id WHERE organization_id = org AND calendar_promo_id = cp.id AND promo_project_id IS NULL;
    UPDATE calendar_cub_rounds SET promo_project_id = v_project_id WHERE organization_id = org AND calendar_promo_id = cp.id AND promo_project_id IS NULL;
    made := made + 1;
  END LOOP;
  RETURN made;
END
$fn$;

-- New permission editorial.settings (Calendar settings: promo project stages, copy platform email) for the Admin role
-- template and every organization's Admin role (Owner gets every permission at boot). Then the switch-over for every
-- organization. One DO block for bypass_rls.
DO $$
DECLARE org record;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT id, 'editorial.settings' FROM platform_role_templates WHERE slug = 'admin'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, id, 'editorial.settings', 'ALLOW'
  FROM roles WHERE slug = 'admin'
  ON CONFLICT (role_id, permission) DO NOTHING;

  FOR org IN SELECT id FROM organizations LOOP
    PERFORM public.promo_projects_from_calendar(org.id);
  END LOOP;
END $$;
