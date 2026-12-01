-- Crowdability is a publisher (it sells as its own affiliate in Reporting's sales data, 4,709 rows). Created as a
-- registry publisher so Reporting products and mailed promos map to it. Type AFFILIATE (it reports through the group's
-- sales data); staff can change it in Console -> Publications. Idempotent: skipped when a live publisher already has
-- that name or alias. Recorded in the platform audit log.
WITH created AS (
  INSERT INTO "ispy_publishers" ("id", "feed", "name", "type", "is_confirmed", "updated_at")
  SELECT gen_random_uuid(), 'FINPUB', 'Crowdability', 'AFFILIATE', true, now()
  WHERE NOT EXISTS (
    SELECT 1 FROM "ispy_publishers"
    WHERE "deleted_at" IS NULL AND (lower("name") = 'crowdability' OR 'Crowdability' = ANY("aliases"))
  )
  RETURNING "id"
)
INSERT INTO "platform_audit_logs" ("id", "actor_id", "action", "target_type", "target_id", "metadata", "created_at")
SELECT gen_random_uuid(), NULL, 'ispy.publisher.created', 'ispy_publisher', created.id::text,
       '{"via":"migration","reason":"Reporting affiliate with no publisher"}'::jsonb, now()
FROM created;
