-- 0185 — the add-on's GST columns typed on a PO line (owner, 07 Dec 2026: "SGST %, CGST %, IGST %, SGST Amt,
-- CGST Amt … cannot be edited. Enable editing … save the updated values correctly and reflect them in the
-- final PO PDF"). On the old site these six were plain fields; here they were worked out from the line's
-- Item Tax Template on every save. Now they can be typed on a draft, and the line remembers that they were
-- (src/lib/purchase/calc/addon.ts typedAddonGst; docs/purchase/06-po-form.md).
--
-- WHAT. One column, added. No existing row, type or constraint is touched.
--   purchase_order_items.addon_gst_typed  BOOLEAN NOT NULL DEFAULT false. False (every existing line): the
--                                         columns are worked out from the template, as before.
-- The DDL is Prisma's own for PurchaseOrderItem.addonGstTyped (the standalone's migration
-- 20261207100000_po_item_addon_gst_typed), made idempotent.
--
-- NUMBER. The next after 0184 in this module's series; take the Main ERP's next free number if 0185 is
-- already used there.
--
-- ORDER. Apply BEFORE the code: every PO save writes the column, and every PO read selects it.
--
-- Applied with:
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/0185-purchase-po-item-addon-gst-typed.sql
-- On production through the Neon SQL tool after a rehearsal on a throwaway branch and a backup branch.
-- NOT RUN by the branch that adds it (fix/po-template-print-and-gst-edit, 07 Dec 2026): the owner's go-ahead
-- first.
--
-- IDEMPOTENT. The column is added only when missing; a second run changes nothing.
-- One transaction. lock_timeout 5 s.
--
-- REFUSES, changing nothing, when purchase_order_items is missing.
--
-- UNDO (by hand; typed GST columns are then worked out from the template again on the next save):
--   ALTER TABLE "purchase_order_items" DROP COLUMN IF EXISTS "addon_gst_typed";
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('purchase_order_items') IS NULL THEN
    RAISE EXCEPTION '0185 refused: table purchase_order_items missing. Nothing was changed.';
  END IF;
END $$;

ALTER TABLE "purchase_order_items" ADD COLUMN IF NOT EXISTS "addon_gst_typed" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
