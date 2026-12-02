-- Captured promos default to "All organizations" (Stephen, 2 Dec 2026: "VidRipper promos should not be organizational
-- only"). A promo made from a VidRipper / Intel video capture (source 'intel-video:...'), an Intel email hand-off
-- ('intel-email:...') or iSpy's Send to Promo Analyzer ('ispy-promo:...', 'ispy-copy:...') is a promo that already
-- mailed publicly, so other organizations may see it even when its publication belongs to a PubCommand organization.
-- A platform admin's stored choice still wins (promos.visibility); this only changes the default. Fail closed stays:
-- a linked publication or publisher this reader cannot see (row-level security, deleted, or its publisher missing)
-- keeps a capture "Organization only".
-- The default, in this order:
--   1. a market promo (ownership external) -> all;
--   2. a creative code (promo_codes kind creative) -> all;
--   3. a linked publication or publisher this reader cannot see -> organization (fail closed);
--   4. a capture (source intel-video:, intel-email:, ispy-) -> all;
--   5. no publication and no publisher -> organization;
--   6. its publication (else its publisher) is linked to a PubCommand organization -> organization;
--   7. otherwise (not on PubCommand) -> all.
-- Rules 3 and 5 never both apply, so putting the fail-closed rule before 5 changes nothing for other promos.
CREATE OR REPLACE FUNCTION public.promo_default_visibility(p_promo_id uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p.ownership = 'external' THEN 'all'
    WHEN EXISTS (SELECT 1 FROM public.promo_codes c WHERE c.promo_id = p.id AND c.kind = 'creative') THEN 'all'
    WHEN (p.publication_ref_id IS NOT NULL AND (pub.id IS NULL OR pp.id IS NULL))
      OR (p.publication_ref_id IS NULL AND p.publisher_ref_id IS NOT NULL AND pr.id IS NULL) THEN 'organization'
    WHEN p.source LIKE 'intel-video:%' OR p.source LIKE 'intel-email:%' OR p.source LIKE 'ispy-%' THEN 'all'
    WHEN p.publication_ref_id IS NULL AND p.publisher_ref_id IS NULL THEN 'organization'
    WHEN (CASE WHEN p.publication_ref_id IS NOT NULL THEN COALESCE(pub.linked_organization_id, pp.linked_organization_id) ELSE pr.linked_organization_id END) IS NOT NULL
      THEN 'organization'
    ELSE 'all'
  END
  FROM public.promos p
  LEFT JOIN public.ispy_publications pub ON pub.id = p.publication_ref_id AND pub.deleted_at IS NULL
  LEFT JOIN public.ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
  LEFT JOIN public.ispy_publishers pr ON pr.id = p.publisher_ref_id AND pr.deleted_at IS NULL
  WHERE p.id = p_promo_id
$$;
