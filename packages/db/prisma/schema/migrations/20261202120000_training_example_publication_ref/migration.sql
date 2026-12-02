-- Packager training examples link their publication to the Publications registry by id (ispy_publications.id).
-- Additive only: a nullable column and an index. Nothing is backfilled; the old "publication" text stays as the
-- fallback for examples with no link.

ALTER TABLE "promo_training_examples" ADD COLUMN "publication_ref_id" UUID;

CREATE INDEX "promo_training_examples_publication_ref_id_idx" ON "promo_training_examples"("publication_ref_id");
