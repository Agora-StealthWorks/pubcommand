-- PubCommand MCP connectors: keep the connecting app's icon (logo_uri) and home page (client_uri) from dynamic
-- client registration, only when they are short https addresses, so the consent page can show the app's icon.
-- Additive only: two nullable columns.
ALTER TABLE "agent_oauth_clients" ADD COLUMN "logo_uri" TEXT;
ALTER TABLE "agent_oauth_clients" ADD COLUMN "client_uri" TEXT;
