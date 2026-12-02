-- VidRipper: HTML transcript pages (the page's copy is the promo, no video), Non-Agora promos, and full-page
-- screenshots taken in the browser by the PubCommand Extension.
ALTER TABLE "intel_videos" ADD COLUMN "capture_kind" TEXT NOT NULL DEFAULT 'video';
ALTER TABLE "intel_videos" ADD COLUMN "non_agora" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "intel_page_shots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "video_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "intel_page_shots_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "intel_page_shots_video_id_position_key" ON "intel_page_shots"("video_id", "position");
CREATE INDEX "intel_page_shots_organization_id_idx" ON "intel_page_shots"("organization_id");
ALTER TABLE "intel_page_shots" ADD CONSTRAINT "intel_page_shots_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "intel_videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "intel_page_shots" ADD CONSTRAINT "intel_page_shots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security for the new tenant table.
ALTER TABLE "intel_page_shots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "intel_page_shots" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "intel_page_shots";
CREATE POLICY tenant_isolation ON "intel_page_shots" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
