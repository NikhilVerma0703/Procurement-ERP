# Final comparison: Stock masters, settings, serial / batch and reports

**Date:** 30-11-2026 · **Asked by the owner (30-11-2026):** "conduct one final, thorough comparison of the entire
original website against our Procurement ERP … every section, subsection, nested page, form, dropdown, button, menu,
field … Preserve all existing data … Do not rebuild anything from scratch." This lane's part: the old **Stock**
workspace's Items and Pricing, Settings, Serial No and Batch, Key Reports, Other Reports and Stock Reports cards, its
shortcuts and dashboard. (Stock Transactions and Tools are lane 5's; the Buying DocTypes and reports lane 3's.)

**Compared against:** the old site's final backup of 30-11-2026 (Postgres `erpnext_backup_test`, schema
`erpnext_legacy`: every `tab<DocType>`, `tabDocField`, `tabCustom Field`, `tabProperty Setter`, `tabSingles`,
`tabWorkspace *`, `tabReport`, `tabDashboard Chart`, `tabNumber Card`), `reference/old-site-buying-stock-facts.txt`,
and ERPNext 14.92.14's own code (the report `.py` / `.js`, `warehouse.py`, `batch.py`, `serial_no.py`,
`item_attribute.py`, `item.js`, `item_dashboard.py`, `get_item_details.py`), and **the scripts the live site served**
on 30-11-2026 17:12 IST (`reference/live-site-2026-11-30/`: each form's `__js`, `__list_js`, `__custom_js`,
`__dashboard`, its served meta, and each report's filter script). The live site itself could not be signed in to from
this lane, so **no report figure was checked live** — see "What was checked" below.

State: **present** (was already here, compared, equal or differences listed) · **built now** (this lane) ·
**not built** (with why).

## Items and Pricing

| Section | State | Notes |
|---|---|---|
| Item | present + **built now** | List, form, variants, Rename, Delete as docs/09. Built now (item.js / item_dashboard.py): **View ›** Stock Balance, Stock Ledger, Stock Projected Qty (a stock item), Item Variant Settings, Variant Details Report (a template, after Show Variants); **Actions › Add / Edit Prices**; the dashboard's **Stock Levels** (each warehouse's actual, reserved, projected bars, 20 a page, as `item_dashboard_list.html`) and its **connections** with counts (Item Price, Material Request, Purchase Order, Purchase Receipt, Delivery Note, Serial No, Batch, Stock Entry, Stock Reconciliation; Item Price / Serial No / Batch open their lists filtered). Not offered: Stock Levels' **Move / Add** (they made Stock Entries from the dashboard; Stock Entry is lane 5's form); the heatmap; the Manufacture / Sell / E-commerce connections (modules not held); item.js's **Duplicate** (not built in this lane: a new Item is made through the masters' form, MasterForm, whose save hand-off is lane 1's); Actions › Publish in Website (no website here). |
| Item Group | present | List + Tree (docs/14 §3). The tree component now also draws Warehouse's. Rename not offered (docs/14). |
| Product Bundle | present | List + form, ERPNext's rules (docs/14 §3). 0 records. What a bundle did to a transaction (packed items) is not applied: none was ever made. |
| Price List | present | List + form; Add / Edit Prices. 9 records. |
| Item Price | present | List + form, ERPNext's rules. 5,231 records on the old site. The **automatic Item Price** from a PO / receipt rate (Stock Settings › Auto Insert Item Price If Missing = 1 on the old site) is **written now** as a pure rule (`stock/stock-settings.ts autoItemPrice`, ERPNext's `insert_item_price`) but **not called**: its hook is in the PO and receipt saves (lanes 3 and 5). **For the integrator:** call it per line on save with the line's rate, conversion factor, the document's currency and buying price list. |
| Shipping Rule | present | 0 records. |
| Pricing Rule | present | 0 records; not applied to transactions (none existed). |
| Promotional Scheme | **not built** | On the Buying workspace's Items & Pricing. 0 records on the old site; its save generated Pricing Rules (`promotional_scheme.py`), which act on nothing here. Needs an owner decision only if promotions are to start. |
| Item Alternative · Item Manufacturer · Customs Tariff Number | present | 0 records; ERPNext's rules (docs/14 §3). |

## Settings (new card in the sidebar)

| Section | State | Notes |
|---|---|---|
| Stock Settings | **built now** (shown, not edited) | The single record as the old site held it (37 values, `scripts/0180`), its five tabs from the old definition. Below the form, **how each setting is used here** (`stock/stock-settings.ts`): **applied** — Item Naming By (Item Code), Valuation Method (FIFO), Allow Negative Stock (off), Clean Description HTML, Batch ID by hand (use_naming_series off), Over Transfer Allowance 0 % (Stock Entry's "over limit" refusal); **kept** (blank, off, or for features not held: default warehouse / UOM / item group, serial-no selector options, re-order (no item had levels), frozen stock (blank)); **rule written, not yet called** — Auto Insert Item Price (above); **not applied yet** — Over Delivery/Receipt Allowance 0 % (a receipt above its PO line's quantity was refused; the receipt's submit here has no such check), Action If Quality Inspection Is Not Submitted / Rejected = Stop. Those three belong to the receipt and quality-inspection saves (lane 5). Editing is not offered: every setting's effect is fixed in code, so a changed value would mislead. |
| Warehouse | **built now** | List (34), **Tree** (List View ▾ › Tree; each warehouse's stock value with everything below it, as `warehouse_tree.js`; New / Add Child / Edit / Delete), form from the old definition, Save / New / Delete with `warehouse.py` and NestedSet: named "{name} - {company abbr}"; parent must be a group of the same company and not itself or below it; a warehouse with children stays a group; Is Group and Company never typed on a saved warehouse (warehouse.js as served: `toggle_enable(["is_group", "company"], false)`; Warehouse Name shown only when new), a group made by the tree's dialog or the form's **Convert to Group / Convert to Ledger** button, with the old refusals ("Warehouses with existing transaction can not be converted to group.", "… with child nodes cannot be converted to ledger"); the **Enable / Disable** button; Default In-Transit Warehouse searches Transit warehouses of the company, Parent Warehouse groups of the company; delete refused while a Bin holds quantity, a ledger entry, a child, a PO / receipt / request / item default / serial no names it; empty Bins go with it; lft / rgt kept (the old numbers unchanged — tested on the old tree). Buttons as served: Enable / Disable, **Stock Balance** (with the company), Convert to Group / Ledger. Not shown: the Address and Contact panels, and the General Ledger button (no accounting here). |
| Unit of Measure (UOM) | **built now** | List (301), form, Save / New / Delete (refused while an item, conversion row, PO line or conversion factor uses it). The importer kept only the three typed columns, so a UOM's old creation / modified stamps are not shown. |
| Item Variant Settings | **built now** (shown, not edited) | The single record with its 76 Variant Fields (`scripts/0180`). Do Not Update Variants (off) and Allow Rename Attribute Value (off) are applied (`masters/item/server.ts`, Item Attribute's save); the fields copied to variants are those this module holds on an item (`masters/item/spec.ts VARIANT_FIELDS`). |
| Brand | **built now** | List + form (1 record, "styrene", with its Brand Defaults; `scripts/0180`). |
| Item Attribute | **built now** | List (5), form with its values (29), Save / New / Delete with `item_attribute.py`: numeric range and increment, a value / abbreviation once each, a value a variant uses may not be dropped (with the old "Edit Not Allowed" message); delete refused while an item uses it. |
| UOM Conversion Factor | **built now** | List + form (235, `scripts/0180`), named MAT-UOM-CNV-##### (the counter raised to 235 by 0180). Also UOM Category (18) and Warehouse Type (1) for the forms' links (not on the workspace). |

## Serial No and Batch (new card)

| Section | State | Notes |
|---|---|---|
| Serial No | **built now** | List (24,803) with `serial_no_list.js`'s status (Delivered, Expired, Inactive, Active), form with the add-on's dimensions (length, width, weight, defects, colour code, thickness, grade, remarks), Save / New / Delete with `serial_no.py`: no warehouse on a new one, item and warehouse fixed once saved, the item must have serial numbers, item name / group / description / brand / warranty period from the item, maintenance status and status worked out; delete refused while an uncancelled ledger entry names it. Item Code searches stock items with serial numbers, and is set once. Not built: the served **View Ledgers** button, which opened the Serial No Ledger report (not on the Stock workspace, not built here). |
| Batch | **built now** | List (3,021) with `batch_list.js`'s status (Disabled, Empty, Expired, Active), form (Item searches stock items with batches), Save / New / Delete with `batch.py`: the item must have batches, batch-wise valuation for a new one (FIFO), expiry from the item's shelf life; delete refused while a ledger entry or serial no names it. Button **View Ledger** (the Stock Ledger for the batch, as served). Not built: the served dashboard's "Stock Levels" (the batch's quantity per warehouse) with its Move / Split buttons (they made Stock Entries; lane 5) and its connections (Purchase Receipt, Delivery Note, Stock Entry, Quality Inspection) — the generic form has no dashboard place yet. |
| Installation Note | **not built — needs owner decision** | A Selling DocType (customer, delivery note, serial nos installed). The old site never made one (no `tabInstallation Note` rows). Would need Customer and Delivery Note entry, which this ERP holds read-only. |
| Serial No Service Contract Expiry · Serial No Status · Serial No Warranty Expiry | **built now** | Report Builder views on the old site: the saved columns, filters (the two expiry reports: delivered by Delivery Note / Sales Invoice, no warehouse) and sort, a page at a time (20 / 100 / 500 / 2500), with Serial No / Item Code / Warehouse filters. |

## Key Reports (new card)

| Report | State | Notes |
|---|---|---|
| Item-wise Price List Rate | **built now** | Report Builder on Item Price (ID, Price List, Currency, Item Code, Brand, Rate; oldest change first). |
| Stock Analytics | **built now** | `stock_analytics.py`: Value or Qty, Weekly / Monthly / Quarterly / Yearly (financial years April–March; weeks from Sunday, the old System Settings), each period's closing balance carried through, a reconciliation setting the quantity, blank for periods not begun; the served filters Item Group (with its children), Item (stock items), Value Or Qty, Brand, Company, Warehouse (with its children), From / To Date, Range; defaults the year's start and end. The chart is not drawn. |
| Stock Qty vs Serial No Count | **built now** | Company and Warehouse required; the old refusal "Warehouse: X does not belong to Y". |
| Delivery Note Trends | **not built here** | ERPNext's `controllers/trends.py`, the same engine as Purchase Receipt Trends (lane 3). 77 Delivery Notes are held (read-only, last 23-12-2024). **For the integrator:** point lane 3's trends port at Delivery Note. |
| Purchase Receipt Trends · Purchase Order Analysis | lane 3 | Listed on this card on the old site; not linked here until lane 3's paths are known (no note from lane 3 in the shared folder). |
| Sales Order Analysis | **not built — needs owner decision** | Selling: no Sales Order is held in this ERP (the Commercial module holds orders of its own). |
| Item Shortage Report | **built now** | Bins of enabled items with projected qty below 0, most short first; Company and Warehouse filters. |
| Batch-Wise Balance History | **built now** | Opening / In / Out / Balance per item, warehouse and batch (float precision 3), the old refusals (an item, warehouse or type needed on a ledger past 10,000 entries — production has ~26,000). Warehouse Type filter (Transit, the two Goods In Transit warehouses) as the old one. |

## Other Reports (new card)

| Report | State | Notes |
|---|---|---|
| Requested Items To Be Transferred | **built now** | The old query report (submitted Material Transfer / Issue requests, not stopped, quantity left), oldest first. |
| Batch Item Expiry Status | **built now** | Enabled batches with stock, made between the dates, days to expiry. |
| Item Prices | **built now** | Last purchase rate (submitted POs and receipts), average valuation rate (Bins), buying and selling price lists as "₹ 100.00 - Standard Buying", currency precision 3. BOM Rate is 0 (no BOM held). Differs: the order of several prices of one item inside its cell follows their creation (the old query had no ORDER BY). |
| Itemwise Recommended Reorder Level | **built now** | The served filters: From / To Date (defaults the year's start and today; "From and To dates are required"), **Item Group required**, Brand. Consumed (ledger out, not transfers) + delivered (Delivery Notes) ÷ days × lead time + safety stock. |
| Item Variant Details | **built now** | A template's variants: attribute values, average buying / selling price list rates, current stock, in production. Open Sales Orders is 0 (Selling not held). |
| Subcontracted Raw Materials To Be Transferred · Subcontracted Item To Be Received | **not built — needs owner decision** | Built on Subcontracting Order (ERPNext 14's subcontracting module), which the old site never used and this ERP does not hold. |

## Stock Reports

| Report | State | Notes |
|---|---|---|
| Stock Ledger · Stock Balance · Stock Projected Qty · Stock Summary · Stock Ageing · Item Price Stock · Warehouse Wise Stock Balance | present | Held equal to the old site's answers by `npm run purchase:golden:stock` (docs/14 §5). Not changed in this lane; the golden checks were not run here (no loaded ERP database on this machine). |

## The Stock workspace

| Part | State | Notes |
|---|---|---|
| Shortcuts | **built now** | `/purchase/stock` (sidebar Stock › Workspace › Stock): Item ("N Available"), Material Request ("N Pending"), Stock Entry, Purchase Receipt and Delivery Note ("N To Bill"), Stock Ledger, Stock Balance, Dashboard. |
| Dashboard "Stock" | **built now** | Number cards Total Active Items, Total Warehouses, Total Stock Value; charts Warehouse wise Stock Value (top 10 non-group warehouses), Purchase Receipt Trends and Delivery Trends (sum of net total, monthly, last year), Item Shortage Summary (ten shortest). Oldest Items links to Stock Ageing's own chart rather than ageing the whole ledger on every visit. Drawn as bars, not Frappe's chart widgets. |
| Cards | present + **built now** | The sidebar's Stock cards in the old order: Items and Pricing, Stock Transactions, Settings, Serial No and Batch, (Tools: lane 5), Key Reports, Other Reports, Stock Reports; the workspace page repeats them. |

## Left, said plainly

* **Delivery Note Trends** (Key Reports) is not built: it is ERPNext's trends engine, the same as lane 3's Purchase Receipt
  Trends; nobody has taken it yet.
* The sidebar's **Stock › Workspace** row is a new navigation entry of this lane's (the old sidebar's "Stock" opened that
  page); the integrator may move or drop it.
* The Stock Settings page's **"Not applied yet"** rows (receipt allowance, the two Quality Inspection actions) were read off
  main as of fad875b3: re-check them once lane 5's receipt and inspection work is merged.
* **Print** of the new DocTypes (Frappe's Standard print) is not built or checked here; no figure was checked live.
* UOMs keep no stamps (typed columns only): their list shows no "last changed", and a UOM's form shows no created / edited
  dates.

## Data

* `scripts/0180-purchase-stock-settings-masters.sql` (**not run**): data only — 257 rows into `purchase_documents`
  (Brand 1, UOM Category 18, UOM Conversion Factor 235, Warehouse Type 1, Stock Settings, Item Variant Settings), each the
  old record whole, ids `importId('pdoc', …)`; raises `MAT-UOM-CNV-` to 235; idempotent (rehearsed twice on a scratch
  local database: 257 rows, one log row, the second run nothing); `action_log` '0180-purchase-stock-settings-masters'.
  Written by `scripts/purchase/gen-0180-stock-masters-data.ts` from the backup. Until it runs the four lists are empty
  and the two settings pages say so. Note: the importer's reload guard counts any row of `purchase_documents` as work
  done here, as it already does on production.
* No schema change. `0181` unused.
* New layouts (Stock Settings, Item Variant Settings, Variant Field, Item Attribute, Item Attribute Value, UOM Conversion
  Factor, UOM Category, Warehouse Type) generated from the backup's own metadata by `scripts/purchase/extract-layouts-pg.ts`
  (checked against four captured layouts: field for field the same).

## What was checked

* **On a database** (`scripts/purchase/check-stock-masters.ts`, 83 / 83 on a throwaway local Postgres built with
  `prisma db push` from this branch's schema, a few rows seeded, and 0180 run): every new screen listed and opened with
  its links; all 13 reports run on their defaults and then each filter (Batch-Wise Balance History gives the seeded batch's
  10, Item Shortage Report the seeded −2, Item Variant Details the variant's attribute); Warehouse saved under a group
  (named "… - PESPL", the tree renumbered with the new ones last and nothing lost), refused under a non-group, Convert to
  Group / Ledger refused as the old site refused, Disable then Enable, delete refused while stock is held; UOM saved and
  edited twice without reloading, delete refused while an item uses it; Item Attribute saved, a duplicate value refused,
  a value a variant uses kept; Batch saved (batch-wise valuation set), refused for an item without batches, delete
  refused while the ledger names it; Serial No saved (Inactive, the item's name taken; a warehouse sent for a new one is
  not kept — read only); Brand saved; a new UOM Conversion Factor named MAT-UOM-CNV-00236; the Item dashboard's counts
  (a buyer's asks only the Purchase Order count) and the workspace's figures. **Not run there:** a delete that succeeds
  (it writes the ERP's action_log, which asks for the signed-in request — the refusals before it were run), the pages'
  rendering, and print.
* **Serial No edits over the old data:** the status and maintenance-status rules give the stored value on all 24,803 of
  the final backup's serial numbers; an edit re-takes the item's name on 2,013 and its item group on 251 of them (items
  renamed or regrouped since), as the old site's own save (serial_no.py validate_item) did.
* **The eight generated layouts** against the served meta of 30-11-2026: Stock Settings, Item Variant Settings, Variant
  Field, Item Attribute, Item Attribute Value and UOM Conversion Factor field for field the same (UOM Category and Warehouse
  Type were not among the served forms).

* **The "present" rows, against the final backup's metadata:** every form layout this lane relies on (Item, Item Group,
  Product Bundle and its row, Price List and its countries, Item Price, Shipping Rule and its rows, Pricing Rule and its
  four rows, Item Alternative, Item Manufacturer, Customs Tariff Number, Warehouse, UOM, UOM Conversion Detail, Brand,
  Batch, Serial No, Item Default, Item Variant Attribute, Item Reorder, Item Supplier, Item Barcode, Item Customer Detail,
  Item Tax, Bin) was rebuilt from the 30 Nov `tabDocField` + Custom Fields + Property Setters and compared with the
  layout captured on 21 Nov: the same fields in the same order with the same labels, types, options, hidden / required /
  read-only flags, conditions, defaults and fetches — the one difference a numeric field's default of 0 that the capture
  left out (Item Price's packing_unit and lead_time_days, Pricing Rule's amounts), which the forms apply anyway. No
  client script, List View Settings or custom field touches these DocTypes beyond those already held (Item's Service
  Item, ITC, Item Color, hidden Tax Type / Rule; Item Price's UOM Factor; Serial No's dimensions).

* The old site's UOMs keep no stamps here (typed columns only), so a UOM edited here would not stop a reload of the old
  backup by itself (the importer's reload guard counts rows); every other record saved by these screens carries its
  stamps (Serial No and Batch joined the guard's "written here with legacy" tables).
* vitest: `tests/purchase/stock-masters.test.ts`, `tests/purchase/stock-reports-more.test.ts` (each rule and report on
  small cases worked by hand from ERPNext's code), and the sidebar / route tests updated for the new cards.
* A plausibility run over the final backup's own ledger (`erpnext_legacy`): Batch-Wise Balance History to 30-11-2026
  gives 2,030 rows whose balances total 4,224,598.874, against the backup's own batch quantities (tabBatch.batch_qty)
  of 4,224,598.808 — the difference is the report's rounding of each row to 3 places; Item Shortage Report gives 56 rows
  for the company.
* **Not checked against the old site's own answers**: the live site was not signed in in this lane, and no local
  database holds the ERP's loaded data, so neither the old `query_report.run` answers nor this ERP's reports over the
  real ledger were compared. Before release, run each new report on production data beside the old site's answer
  (or its final backup), as docs/14 §5 did for the first seven.
