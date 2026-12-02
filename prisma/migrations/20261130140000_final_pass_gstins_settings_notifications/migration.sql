-- The Procurement ERP's final pass of 30-11-2026, as merged into the Main ERP (its scripts 0177, 0178, 0184).
-- DDL only: the data those scripts loaded on production (0178's legacy fill, 0180, 0182) comes from the
-- importer here (migrate/build.ts fills purchase_supplier_groups.legacy).

-- 0177: the GSTIN lookup memory (docs/16-gstin-autofill.md; lib/purchase/gst-api/store.ts).
CREATE TABLE "purchase_gstins" (
    "gstin" TEXT NOT NULL,
    "status" TEXT,
    "registration_date" DATE,
    "cancelled_date" DATE,
    "is_blocked" BOOLEAN NOT NULL DEFAULT false,
    "last_updated_on" TIMESTAMP(3),
    "info" JSONB,
    "info_fetched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_gstins_pkey" PRIMARY KEY ("gstin")
);
CREATE INDEX "purchase_gstins_status_idx" ON "purchase_gstins"("status");

-- 0178: the Supplier Group screen keeps each group's old row (docs/16-final-audit-buying.md §6).
ALTER TABLE "purchase_supplier_groups" ADD COLUMN "legacy" JSONB;

-- 0184: the old site's e-mail notifications (docs/16-notifications.md; lib/purchase/notify/).
CREATE TABLE "purchase_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_settings_pkey" PRIMARY KEY ("key")
);
CREATE TABLE "purchase_notification_log" (
    "id" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "doctype" TEXT NOT NULL,
    "doc_name" TEXT NOT NULL,
    "event_key" TEXT NOT NULL,
    "value" TEXT,
    "status" TEXT NOT NULL,
    "recipients" TEXT,
    "subject" TEXT,
    "error" TEXT,
    "by_email" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_notification_log_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "purchase_notification_log_rule_doctype_doc_name_event_key_key" ON "purchase_notification_log"("rule", "doctype", "doc_name", "event_key");
CREATE INDEX "purchase_notification_log_at_idx" ON "purchase_notification_log"("at");
