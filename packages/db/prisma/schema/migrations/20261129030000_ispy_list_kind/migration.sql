-- iSpy lists are editorial or dedicated (the Publication Setup code they carry).
ALTER TABLE "ispy_lists" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'EDITORIAL';
UPDATE "ispy_lists" SET "kind" = 'DEDICATED' WHERE "dedicated_pub_code" IS NOT NULL AND "editorial_pub_code" IS NULL;
