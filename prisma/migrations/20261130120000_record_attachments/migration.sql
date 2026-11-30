-- Attachments of any record (owner, 30-11-2026: the old form sidebar's "Attach File" on every form):
-- a Stock or master record's attachment names its DocType and record; a PO's keeps order_id.
ALTER TABLE "purchase_attachments" ADD COLUMN "doctype" TEXT;
ALTER TABLE "purchase_attachments" ADD COLUMN "record_id" TEXT;
ALTER TABLE "purchase_attachments" ADD COLUMN "record_name" TEXT;
CREATE INDEX "purchase_attachments_doctype_record_id_idx" ON "purchase_attachments"("doctype", "record_id");
