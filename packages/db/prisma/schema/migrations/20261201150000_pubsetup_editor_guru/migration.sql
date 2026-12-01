-- Publication Setup editors link to the Publications registry guru they are (one record per real thing).
-- Additive only: a nullable column, its foreign key (cleared when the guru is deleted) and an index.
-- pubsetup_editors keeps its tenant row-level security; the reference to a platform table is like promos.publisher_ref_id.
-- Filled by Publication Setup saves and the job ispy.sync-publication-setup (name/alias match only, never a new guru).
ALTER TABLE "pubsetup_editors" ADD COLUMN "ispy_guru_id" UUID;
ALTER TABLE "pubsetup_editors" ADD CONSTRAINT "pubsetup_editors_ispy_guru_id_fkey" FOREIGN KEY ("ispy_guru_id") REFERENCES "ispy_gurus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "pubsetup_editors_ispy_guru_id_idx" ON "pubsetup_editors"("ispy_guru_id");
