-- Platform Support: an "Agents only" audience (read by support agents, never shown on the Support
-- pages) and a per-profile agent context (extra instructions and background for that agent).

ALTER TABLE "platform_support_profiles" ADD COLUMN "agent_context" TEXT NOT NULL DEFAULT '';

INSERT INTO "platform_support_audiences" ("id", "slug", "name", "description", "order", "updated_at") VALUES
  (gen_random_uuid(), 'agents-only', 'Agents only', 'Read by support agents only (ElevenLabs, the API, AI agents); never shown on the Support pages.', 40, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Every existing agent profile may read it (it holds what agents need, such as the links guide).
UPDATE "platform_support_profiles"
SET "audiences" = array_append("audiences", 'agents-only')
WHERE NOT ('agents-only' = ANY("audiences"));
