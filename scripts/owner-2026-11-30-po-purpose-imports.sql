-- ############################################################################
-- NOT RUN ON PRODUCTION YET. Written 30 Nov 2026 for the owner's go-ahead.
-- Run it WITH the deploy that changes the Purpose options (or just after it).
-- ############################################################################
--
-- Procurement ERP, the PO's Purpose (purchase_orders.purpose_of_purchase; the old site's custom
-- field custom_purpose_of_purchase). The owner, 30 Nov 2026: the options become General, Domestic,
-- Imports (they were General / Domestic / Exports), and the one PO that says "Exports",
-- PUR-ORD/25-26/00663 (submitted, To Bill), is changed to "Imports". Checked that day on the old
-- site's backup (erpnext_legacy."tabPurchase Order"): Exports 1 (that PO), Domestic 6, General
-- 1,923, blank 1,327.
--
-- KEYED ON THE VALUE, NOT THE NUMBER: every PO still saying "Exports" (on the backup, that one PO; its
-- date, 08-09-2025, keeps its number through the financial-year rename). A later TOP-UP from the old site's
-- export (npm run purchase:topup:xlsx) updates existing POs from the old export and so writes "Exports" back:
-- run this script again after any top-up.
--
-- What it does, in one transaction:
--   * sets every such PO's Purpose to "Imports" and its updated_at,
--     so a form opened before the change refuses to save over it;
--   * adds the change to the PO's timeline as a Version, as an edit would ("Administrator changed
--     the value of Purpose from Exports to Imports"; by_email NULL is shown as Administrator, as
--     Frappe showed a change made by a patch);
--   * writes one action_log row, action 'owner-2026-11-30-po-purpose-imports'.
-- The PO's `legacy` JSON (the old site's row as it was loaded) is left as recorded; nothing reads
-- the Purpose from it (the list, the form, the prints and the filters read the column).
--
-- IDEMPOTENT: a second run finds no PO saying "Exports", changes nothing and logs nothing.
-- The last SELECT shows the PO afterwards and any PO still saying "Exports" (none expected).
--
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/owner-2026-11-30-po-purpose-imports.sql
-- (prisma db execute prints no rows; to see the check, paste the file into the Neon SQL editor.)
--
-- UNDO (by hand, only if asked): the same three steps with 'Imports' and 'Exports' swapped.

BEGIN;

WITH changed AS (
  UPDATE purchase_orders
     SET purpose_of_purchase = 'Imports', updated_at = now()
   WHERE purpose_of_purchase = 'Exports'
  RETURNING id, number
), version AS (
  INSERT INTO purchase_order_events (id, source, order_id, order_number, kind, at, by_email, data)
  SELECT gen_random_uuid()::text, 'script', c.id, c.number, 'Version'::purchase_order_event_kind, now(), NULL,
         jsonb_build_object(
           'added', '[]'::jsonb,
           'changed', jsonb_build_array(jsonb_build_array('custom_purpose_of_purchase', 'Exports', 'Imports')),
           'removed', '[]'::jsonb,
           'row_changed', '[]'::jsonb,
           'data_import', NULL,
           'updater_reference', NULL)
    FROM changed c
  RETURNING order_number
)
INSERT INTO action_log (id, actor, kind, model, summary, payload)
SELECT gen_random_uuid()::text, 'owner script (scripts/owner-2026-11-30-po-purpose-imports.sql)', 'edit', 'PurchaseOrder',
       format('Procurement ERP: Purpose "Exports" changed to "Imports" on %s (the owner, 30 Nov 2026).', string_agg(order_number, ', ' ORDER BY order_number)),
       jsonb_build_object('action', 'owner-2026-11-30-po-purpose-imports', 'from', 'Exports', 'to', 'Imports',
                          'orders', jsonb_agg(order_number ORDER BY order_number))
  FROM version
HAVING count(*) > 0;

SELECT number, doc_status, status, purpose_of_purchase, updated_at
  FROM purchase_orders
 WHERE number = 'PUR-ORD/25-26/00663' OR purpose_of_purchase = 'Exports'
 ORDER BY number;

COMMIT;
