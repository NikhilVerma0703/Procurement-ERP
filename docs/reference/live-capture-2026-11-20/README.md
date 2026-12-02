# Buying, the rest of the old site: what to build next (captured 20-11-2026)

**The owner, 20 Nov 2026:** the ERP's Buying must be *exactly* the old site
(pacificengineeredsurfaces.nestorhawk.com, ERPNext 14.92.14 + NestorHawk's `pacific_group` add-on),
with all its details and data, because the team continues its work from the ERP.

**The old site's subscription ends about 21-11-2026** (Nikhil's `PO_Migration_Guide.md`, 16-11-2026:
"ends in about 5 days"). Everything below that only the live site has was captured on 20-11-2026.

## Where things stand

- **In the ERP and live:** Purchase Order (list, form, workflow, the PO sheets) and its masters —
  Supplier, Item, Address, Contact, the tax / payment-terms / terms templates — Nikhil's Procurement
  ERP, merged 19-11-2026 (`docs/purchase/`). **All 3,225 POs** and their masters were loaded on
  20-11-2026 from the old site's backup `20261120_172712` (17:27 IST), reconciled exact
  (`npm run purchase:verify` ✓, golden check 0 unexplained).
- **The whole old database is in hand:** that backup holds all 751 tables
  (`data/erpnext-backup/`, git-ignored, on the owner's PC). Every record of every screen below is
  there, with each doctype's fields, custom fields, property setters and print formats.
- **Not built yet:** the screens below.

## What the team used on the old site (counted 20-11-2026)

| Doctype | Records | Last 90 days | Where it lives in ERPNext | Build |
|---|---:|---:|---|---|
| **Gate Entry** | 4,673 | 658 | `pacific_group` add-on (custom doctype) | yes — daily |
| **Purchase Receipt** | 5,585 | 654 | ERPNext Stock + add-on script and custom fields | yes — daily |
| **Item Price** | 5,217 | 385 | ERPNext Stock | yes |
| **Landed Cost Voucher** | 378 | 26 | ERPNext Stock | yes |
| Material Request | 4,145 | 0 | ERPNext Stock | history (read-only) |
| Stock Entry | 4,496 | 0 | ERPNext Stock | history (read-only) |
| Quality Inspection | 2,375 | 0 | ERPNext Stock | history (read-only) |
| Batch / Serial No | 3,021 / 21,393 | 0 | ERPNext Stock | history (read-only) |
| Request for Quotation, Supplier Quotation, Purchase Invoice, Payment Entry | 1 / 0 / 1 / 3 | 0 | ERPNext | not needed |
| Defects (add-on) | 26 | 0 | `pacific_group` | not needed |

The Buying workspace's reports (Purchase Order Analysis, Purchase Analytics, Items to Order and
Receive, Item-wise Purchase History, Purchase Order Trends, Procurement Tracker) and its dashboard are
a separate, later step.

## Gate Entry (the add-on's own doctype)

Naming series `GE-25-26-.#####` (also `GE-.{financial_year}.-.#####`). Submittable, amendable.
List view: Po No, Supplier, Inward No, Inward Date.

| Field | Type | Notes |
|---|---|---|
| naming_series | Select | required |
| location | Data | default "Hosur" |
| po_no | Link → Purchase Order | required; picker: submitted, not Closed, `per_received < 99` |
| invoice_no | Data | the supplier's invoice |
| inward_no | Link → Purchase Receipt | read-only, set after submit: the receipt made from this entry |
| supplier | Link → Supplier | required, fetched from the PO |
| invoice_date | Date | default today |
| gate_entry_date | Date | set to today on a new entry |
| inward_date | Date | read-only, fetched from the receipt's posting date |
| po_date | Date | fetched from the PO |
| financial_year | Link → Fiscal Year | |
| vehicle_no | Data | required |
| items | Table → Gate Entry Item | required; rows come from the PO, none added by hand |

**Gate Entry Item:** po_no (read-only), po_date, item_code (read-only), item_description, uom,
po_qty (read-only), item_qty (typed), bal_qty (read-only, `po_qty − item_qty`), po_item_name.

**Behaviour** (`gate_entry.js`, verbatim):
- Choosing a PO calls the server's `po_items(po_no)`: one row per PO line **still to receive**,
  `qty = PO qty − received qty`. Probed on PUR-ORD/25-26/02373: 100 − 73.48 → 26.52 t,
  350 − 348.27 → 1.73 t, and so on; the form keeps only rows with qty > 0.
- Typing a row's Item Qty sets Bal Qty.
- A submitted entry with no Inward No shows **Create → Purchase Receipt**: the server's
  `create_purchase_receipt(source_name=PO, ge)` maps the PO to a new receipt, and the form then
  sets the receipt's `gate_entry`, `bill_no` (← invoice_no) and `bill_date` (← invoice_date).
- Once that receipt exists, the entry's `inward_no` holds its number (e.g. GE-25-26-03189 →
  PR/25-26/MM-03124). The add-on's Python (not captured: server code is not downloadable) sets it;
  the backup's rows show the link for every entry that has one.
- Print format: **GATE ENTRY PRINT** (a Print Format Builder layout; its definition is the
  `tabPrint Format` row in the backup).

## Purchase Receipt (ERPNext's, with the add-on)

ERPNext 14.92.14's Purchase Receipt plus India Compliance plus `purchase_receipt.addon.js` (verbatim
here). Naming series `PR/25-26/.MM-` (default). What the add-on adds:
- **Custom fields on the receipt:** bill_no "Supplier Invoice No", bill_date, gate_entry (link,
  read-only, in list view), custom_mode_of_transport (fetched from the PO),
  custom_inspection_required_before_purchase, the **Cost Overheads** table (`services_items`, the
  same table the PO has), the GST breakup table, transporter / vehicle / driver / distance fields.
- **On the receipt's lines:** bags_qty "Bags Qty", accepted_bags_no "Accepted Bags No",
  gst_hsn_code, is_ineligible_for_itc; and the per-line SGST/CGST/IGST columns that
  `item_tax` fills, exactly as on the PO (`docs/purchase/04-calculation-engine.md`).
- **Server functions** it calls — `services_charges`, `get_account_head`, `item_tax` in
  `pacific_group.customisations.custom_purchase_invoice` — are the ones the PO form calls; Nikhil
  probed them on 16-11-2026 (`docs/reference/live-capture/addon-server-probe-2026-11-16.md` in the
  Procurement repo).
- **Print formats:** Goods Receipt, Puchase Receipt Format, Purchase Receipt PF, QR Codes, Test PR
  (all `tabPrint Format` rows in the backup).
- Receipts are what move a PO's `per_received` and its status (To Receive and Bill → To Bill);
  in the ERP today those are frozen at the backup's values, since nothing records a receipt.

## Item Price, Landed Cost Voucher

Stock ERPNext 14.92.14 doctypes with no add-on code; their custom fields, if any, are in the
backup's `tabCustom Field`.

## Before the old site goes

1. **A final backup on its last day** (`/app/backups` → ⋯ → Download Files Backup), after PO, gate
   entry and receipt entry have stopped there. The POs were loaded from the 17:27 backup of
   20-11-2026; anything entered later is not in the ERP. While nobody has worked in the ERP's Buying,
   the PO import can be re-run on the newer backup (`npm run purchase:import -- --force --target …`).
2. **Screens and sheets for reference:** screenshots of a Gate Entry and a Purchase Receipt (form
   and list), and a PDF of each print format above for a few records. These hold business data:
   keep them out of git (as the Procurement repo keeps `docs/reference/live-capture/pdfs/`).
