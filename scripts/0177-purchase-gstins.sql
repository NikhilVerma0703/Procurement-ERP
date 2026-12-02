-- 0177 — the Procurement ERP's GSTIN lookup memory (the GSTIN/UIN verification and supplier autofill
-- of 30 Nov 2026, docs/purchase/16-gstin-autofill.md): one table, purchase_gstins, holding per GSTIN
--   * the old site's GSTIN doctype (India Compliance 14, doctype/gstin): its status (Active, Cancelled,
--     Inactive, Suspended, Provisional, Invalid), registration and cancellation dates, blocked flag and
--     when the status was last fetched — what the supplier and address forms show under GSTIN, and what a
--     draft Purchase Order checks against its date (fetched again after 30 days);
--   * the last answer of the GSTIN lookup (the GST portal's taxpayer record, as the provider returned it:
--     Appyflow's taxpayerInfo) and when it came, so a lookup made in the last 7 days is used again instead
--     of spending another paid request (the old site's archive_party_info_days = 7).
--
-- WHAT. Additions only: one new table and its index. No existing row, type or constraint is touched.
--   purchase_gstins   gstin (primary key), status, registration_date, cancelled_date, is_blocked,
--                     last_updated_on, info (jsonb), info_fetched_at, created_at, updated_at;
--                     index on status
-- The Prisma side: PurchaseGstin, after PurchaseDocumentRename. The code (src/lib/purchase/gst-api/store.ts)
-- reaches it by raw SQL and works without it: until this has run nothing is kept and every lookup is a
-- fresh call, so it may go before or after the code.
--
-- No foreign key: a GSTIN is kept whatever party or address carries it, as on the old site.
-- The old site's 730 GSTIN rows (erpnext_legacy."tabGSTIN": 721 Active, 6 Cancelled, 3 Suspended) are
-- NOT loaded by this script; the columns hold them as they are if the importer is taught to.
--
-- Applied with:
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/0177-purchase-gstins.sql
-- On production through the Neon SQL tool after a rehearsal on a throwaway branch and a backup branch.
--
-- IDEMPOTENT. Every object is added only when missing; a second run changes nothing and logs nothing.
-- One transaction, lock_timeout 5 s.
--
-- REFUSES, changing nothing, when action_log is missing, or purchase_gstins is already there without one
-- of its columns.
--
-- UNDO (by hand; the table holds only what can be fetched again):
--   DROP TABLE IF EXISTS "purchase_gstins";
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE added (what text, kind text) ON COMMIT DROP;

DO $$
DECLARE hit text;
BEGIN
  IF to_regclass('action_log') IS NULL THEN
    RAISE EXCEPTION '0177 refused: table action_log missing. Nothing was changed.';
  END IF;
  IF to_regclass('purchase_gstins') IS NOT NULL THEN
    SELECT string_agg(c, ', ' ORDER BY c) INTO hit
      FROM unnest(ARRAY['gstin','status','registration_date','cancelled_date','is_blocked','last_updated_on','info','info_fetched_at','created_at','updated_at']) AS c
     WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = current_schema() AND table_name = 'purchase_gstins' AND column_name = c);
    IF hit IS NOT NULL THEN
      RAISE EXCEPTION '0177 refused: purchase_gstins is already here without column(s) %. Nothing was changed.', hit;
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('purchase_gstins') IS NULL THEN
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
    INSERT INTO added VALUES ('table purchase_gstins', '2 table');
  END IF;
  IF to_regclass('purchase_gstins_status_idx') IS NULL THEN
    CREATE INDEX "purchase_gstins_status_idx" ON "purchase_gstins"("status");
    INSERT INTO added VALUES ('index purchase_gstins_status_idx', '3 index');
  END IF;
END $$;

INSERT INTO action_log (id, actor, kind, model, summary, payload)
SELECT gen_random_uuid()::text, 'schema change (scripts/0177)', 'edit', 'PurchaseGstin',
       format('Procurement ERP: the GSTIN lookup memory, statuses and 7-day archive (scripts/0177): %s.',
              CASE WHEN count(*) = 0 THEN 'all of it already in place'
                   ELSE string_agg(what, '; ' ORDER BY kind, what) END),
       jsonb_build_object('action', '0177-purchase-gstins',
                          'added', COALESCE(jsonb_agg(what ORDER BY kind, what), '[]'::jsonb))
FROM added
HAVING count(*) > 0
    OR NOT EXISTS (SELECT 1 FROM action_log WHERE payload->>'action' = '0177-purchase-gstins');

COMMIT;
