-- Reporting's sales data names The Oxford Group "Oxford Financial Group" (293,755 sales rows). Requested by the publisher (staff) to be
-- added as an "Also called" name so Reporting products and promos map to The Oxford Group. Idempotent; a no-op when the
-- publisher is missing or already has the alias. Recorded in the platform audit log.
WITH target AS (
  SELECT id FROM "ispy_publishers"
  WHERE "deleted_at" IS NULL AND lower("name") = 'the oxford group'
    AND NOT ('Oxford Financial Group' = ANY("aliases"))
  ORDER BY "created_at" LIMIT 1
), updated AS (
  UPDATE "ispy_publishers" p SET "aliases" = array_append(p."aliases", 'Oxford Financial Group'), "updated_at" = now()
  FROM target WHERE p.id = target.id
  RETURNING p.id
)
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.publisher.updated', 'ispy_publisher', updated.id::text,
       '{"via":"migration","aliasAdded":"Oxford Financial Group"}'::jsonb, now()
FROM updated;
