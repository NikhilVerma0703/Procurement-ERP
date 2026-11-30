-- Each document renamed to its own date's financial year (owner, 30-11-2026; scripts/fy-rename.ts): its old
-- name, so the search still finds a document by the number printed on paper and the checks against the old
-- site's own answers can map names back.
CREATE TABLE "purchase_document_renames" (
    "id" TEXT NOT NULL,
    "table_name" TEXT NOT NULL,
    "record_id" TEXT NOT NULL,
    "old_name" TEXT NOT NULL,
    "new_name" TEXT NOT NULL,
    "renamed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_document_renames_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "purchase_document_renames_table_name_old_name_key" ON "purchase_document_renames"("table_name", "old_name");
CREATE INDEX "purchase_document_renames_old_name_idx" ON "purchase_document_renames"("old_name");
CREATE INDEX "purchase_document_renames_new_name_idx" ON "purchase_document_renames"("new_name");
