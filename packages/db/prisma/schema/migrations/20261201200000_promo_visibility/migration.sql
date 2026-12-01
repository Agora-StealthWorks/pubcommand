-- Per-promo visibility (docs/PROMO-MODEL.md "Who sees a promo"). Replaces the "sent" rule for sharing.
--   organization: only the owning organization (and the console) sees it;
--   all:          every organization sees it, read-only (no money; the copy per the owner's "Include the copy");
--   platform:     only the console (platform staff) sees it, not even the owner.
-- `visibility` is NULL until a platform admin sets it (`visibility_source` = 'staff'); while NULL the effective value
-- is the default, computed at read time by promo_default_visibility() from the promo's links and creative code, so it
-- follows every change of links, codes and registry organization links with nothing to recompute. Additive and
-- idempotent.
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "visibility" TEXT;
ALTER TABLE "promos" ADD COLUMN IF NOT EXISTS "visibility_source" TEXT NOT NULL DEFAULT 'default';
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_visibility_check";
ALTER TABLE "promos" ADD CONSTRAINT "promos_visibility_check" CHECK (
  ("visibility" IS NULL AND "visibility_source" = 'default')
  OR ("visibility" IN ('organization', 'all', 'platform') AND "visibility_source" = 'staff')
);

-- The default (the one rule, in this order):
--   1. a market promo (ownership external) -> all;
--   2. a creative code (promo_codes kind creative) -> all;
--   3. no publication and no publisher -> platform in the console workspace, organization elsewhere;
--   4. its publication (else its publisher) is linked to a PubCommand organization -> organization;
--   5. otherwise (Brownstone, competitors, other houses: not on PubCommand) -> all.
CREATE OR REPLACE FUNCTION public.promo_default_visibility(p_promo_id uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p.ownership = 'external' THEN 'all'
    WHEN EXISTS (SELECT 1 FROM promo_codes c WHERE c.promo_id = p.id AND c.kind = 'creative') THEN 'all'
    WHEN p.publication_ref_id IS NULL AND p.publisher_ref_id IS NULL THEN
      CASE WHEN o.slug = 'pubcommand-console' THEN 'platform' ELSE 'organization' END
    WHEN (CASE WHEN pub.id IS NOT NULL THEN COALESCE(pub.linked_organization_id, pp.linked_organization_id) ELSE pr.linked_organization_id END) IS NOT NULL
      THEN 'organization'
    ELSE 'all'
  END
  FROM promos p
  JOIN organizations o ON o.id = p.organization_id
  LEFT JOIN ispy_publications pub ON pub.id = p.publication_ref_id
  LEFT JOIN ispy_publishers pp ON pp.id = pub.publisher_id
  LEFT JOIN ispy_publishers pr ON pr.id = p.publisher_ref_id
  WHERE p.id = p_promo_id
$$;
