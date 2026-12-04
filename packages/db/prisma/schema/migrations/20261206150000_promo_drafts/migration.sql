-- Calendar step 4: draft copy on promo projects (uploads, analysis per draft, Go Live).
-- promo_drafts was created in 20261204150000; this adds what the drafts section needs. Draft copy and its analysis
-- live only here: never in promo_versions (until Go Live copies the chosen draft), the Promo Model or the Brain.

ALTER TABLE "promo_drafts"
  ADD COLUMN "note" TEXT,
  ADD COLUMN "analysis_status" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "analysis_trigger" TEXT,
  ADD COLUMN "analysis_requested_at" TIMESTAMP(3),
  ADD COLUMN "analysis_started_at" TIMESTAMP(3),
  ADD COLUMN "analysis" JSONB,
  ADD COLUMN "analysis_error" TEXT,
  ADD COLUMN "score" INTEGER,
  ADD COLUMN "analyzed_at" TIMESTAMP(3),
  ADD COLUMN "analyzed_by_id" UUID,
  ADD COLUMN "promo_version_id" UUID,
  ADD COLUMN "deleted_by_id" UUID;

-- none | queued | running | done | failed. trigger: manual (Analyze) | stage (a stage marked auto-analyze) | agent.
ALTER TABLE "promo_drafts" ADD CONSTRAINT "promo_drafts_analysis_status_check" CHECK ("analysis_status" IN ('none', 'queued', 'running', 'done', 'failed'));
ALTER TABLE "promo_drafts" ADD CONSTRAINT "promo_drafts_score_check" CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 100));
CREATE UNIQUE INDEX "promo_drafts_id_organization_id_key" ON "promo_drafts"("id", "organization_id");
CREATE INDEX "promo_drafts_analysis_status_idx" ON "promo_drafts"("analysis_status") WHERE "analysis_status" IN ('queued', 'running');
-- The live promo_versions row Go Live made from this draft.
ALTER TABLE "promo_drafts" ADD CONSTRAINT "promo_drafts_promo_version_id_fkey" FOREIGN KEY ("promo_version_id") REFERENCES "promo_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The uploaded file of a draft (Word or PDF), kept like the other apps' uploads (bytes in the database). Read only
-- through the project page's download route, which applies the draft visibility rule.
CREATE TABLE "promo_draft_files" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "draft_id" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_draft_files_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "promo_draft_files_draft_id_key" ON "promo_draft_files"("draft_id");
CREATE INDEX "promo_draft_files_organization_id_idx" ON "promo_draft_files"("organization_id");
ALTER TABLE "promo_draft_files" ADD CONSTRAINT "promo_draft_files_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "promo_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- The file's organization is always its draft's.
ALTER TABLE "promo_draft_files" ADD CONSTRAINT "promo_draft_files_draft_org_fkey" FOREIGN KEY ("draft_id", "organization_id") REFERENCES "promo_drafts"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The project: which draft went live, and who launched it (launched_at exists).
ALTER TABLE "promo_projects"
  ADD COLUMN "live_draft_id" UUID,
  ADD COLUMN "launched_by_id" UUID;
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_live_draft_id_fkey" FOREIGN KEY ("live_draft_id") REFERENCES "promo_drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "promo_draft_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promo_draft_files" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "promo_draft_files";
CREATE POLICY tenant_isolation ON "promo_draft_files" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
