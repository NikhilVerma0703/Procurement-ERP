-- The add-on's GST columns on a PO line (SGST %, CGST %, IGST % and their amounts) typed on the form
-- (owner, 07-12-2026: editable on a draft, as on the old site). False: worked out from the line's Item
-- Tax Template on every save, as before; every existing line keeps that.
ALTER TABLE "purchase_order_items" ADD COLUMN "addon_gst_typed" BOOLEAN NOT NULL DEFAULT false;
