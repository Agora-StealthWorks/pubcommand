-- Console-workspace promos follow the normal visibility rule (docs/PROMO-MODEL.md "Who sees a promo"): the special
-- default that made them "Platform admins only" is removed (Stephen, 1 Dec 2026: organizations should see each
-- other's promos unless permissions say otherwise). Platform admins can still set any promo with the dropdown; a
-- stored staff choice is unchanged.
-- The default, in this order:
--   1. a market promo (ownership external) -> all;
--   2. a creative code (promo_codes kind creative) -> all;
--   3. no publication and no publisher -> organization;
--   4. a linked publication or publisher this reader cannot see (row-level security, deleted, or its publisher
--      missing) -> organization (fail closed);
--   5. its publication (else its publisher) is linked to a PubCommand organization -> organization;
--   6. otherwise (not on PubCommand) -> all.
CREATE OR REPLACE FUNCTION public.promo_default_visibility(p_promo_id uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p.ownership = 'external' THEN 'all'
    WHEN EXISTS (SELECT 1 FROM public.promo_codes c WHERE c.promo_id = p.id AND c.kind = 'creative') THEN 'all'
    WHEN p.publication_ref_id IS NULL AND p.publisher_ref_id IS NULL THEN 'organization'
    WHEN (p.publication_ref_id IS NOT NULL AND (pub.id IS NULL OR pp.id IS NULL))
      OR (p.publication_ref_id IS NULL AND pr.id IS NULL) THEN 'organization'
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
