-- Book Library: uploaded marketing and copywriting books the AI reads into the Master Brain.
CREATE TABLE "main_brain_books" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "category" TEXT NOT NULL DEFAULT 'Copywriting',
    "niche" TEXT NOT NULL DEFAULT 'general',
    "filename" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "sections_done" INTEGER NOT NULL DEFAULT 0,
    "sections_total" INTEGER NOT NULL DEFAULT 0,
    "notes_written" INTEGER NOT NULL DEFAULT 0,
    "scanned" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "main_brain_books_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "main_brain_books_status_created_at_idx" ON "main_brain_books"("status", "created_at");

-- Platform table: only platform code that sets app.bypass_rls may read or write it.
ALTER TABLE "main_brain_books" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "main_brain_books" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "main_brain_books";
CREATE POLICY platform_only ON "main_brain_books" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
