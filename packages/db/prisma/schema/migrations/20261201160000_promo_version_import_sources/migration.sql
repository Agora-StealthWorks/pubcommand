-- Promo Model copy import (job promo-model.copy-import): versions loaded from the Promo Catalog notes and the testbed's
-- full copies. Additive: every existing source stays allowed.
ALTER TABLE "promo_versions" DROP CONSTRAINT IF EXISTS "promo_versions_source_check";
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_source_check" CHECK ("source" IN ('docx', 'pdf_text', 'vision_transcript', 'video_transcript', 'pasted', 'page_capture', 'catalog_import', 'testbed_import'));
