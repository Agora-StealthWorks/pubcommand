-- The Oxford Group's SMS signup account, exactly as OxfordHub PLF / the "OG SMS Signup" plugin had it:
-- the Oxford Group SMS signup API, system iterablev2, texts from The Oxford Club, the MTA privacy and SMS terms links.
-- Only The Oxford Group's publications, and only where nothing has been entered yet.
-- No list codes, source codes or campaigns: each publication enters its own list code before switching SMS signup on,
-- so these stay off ("Incomplete") until then. Every other organization stays "Not set up".
UPDATE "calendar_publications" AS p
SET "sms_api_url"      = 'https://dnzkifeab6.execute-api.us-east-1.amazonaws.com/Prod/PostSMSSignup',
    "sms_system"       = 'iterablev2',
    "sms_company_name" = COALESCE(p."sms_company_name", 'The Oxford Club'),
    "sms_privacy_url"  = COALESCE(p."sms_privacy_url", 'https://monumenttradersalliance.com/privacy-policy'),
    "sms_terms_url"    = COALESCE(p."sms_terms_url", 'https://monumenttradersalliance.com/terms-and-conditions-sms/')
WHERE p."sms_api_url" IS NULL
  AND p."sms_system" IS NULL
  AND p."organization_id" IN (
    SELECT o."id" FROM "organizations" o WHERE lower(o."name") = 'the oxford group'
    UNION
    SELECT ip."linked_organization_id" FROM "ispy_publishers" ip
    WHERE ip."linked_organization_id" IS NOT NULL
      AND (lower(ip."name") = 'the oxford group' OR 'The Oxford Group' = ANY(ip."aliases"))
  );
