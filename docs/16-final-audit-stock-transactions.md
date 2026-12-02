# Final audit — Stock › Stock Transactions and Tools

**Date:** 30-11-2026 · **Asked by the owner (30-11-2026):** "conduct one final, thorough comparison of the entire
original website against our Procurement ERP … every section, subsection, nested page, form, dropdown, button,
menu, field … Do not wait for me to identify missing features individually … Preserve all existing data … Do not
rebuild anything from scratch." This lane: the old Stock workspace's **Stock Transactions** card (Material Request,
Stock Entry, Delivery Note, Purchase Receipt, Pick List, Delivery Trip, and the add-on's Gate Entry) and its **Tools**
card (Stock Reconciliation, Landed Cost Voucher, Packing Slip, Quality Inspection, Quality Inspection Template,
Quick Stock Balance), and the add-on's **Defects**.

## How it was compared

* **The old site's definitions on 30-11-2026** (its backup, Postgres `erpnext_backup_test`, schema
  `erpnext_legacy`): every DocType's `tabDocField` + `tabCustom Field` + `tabProperty Setter` merged into the
  layout shape this module draws forms from, and diffed field by field (type, label, options, mandatory, hidden,
  read only, depends_on, mandatory/read-only depends_on, default, fetch_from, in list view, in standard filter)
  against `src/lib/purchase/doc/layouts/*.json` (captured live on 21-11-2026). **Every in-scope form is equal**,
  but for three kinds of noise: a Check's default "0" (the capture leaves it out; the same value), and the field
  order of Delivery Note, Packing Slip Item and Quality Inspection Reading (custom fields inserted after a field;
  the capture is the live form's own order, so the capture stands). Three DocTypes had no capture: Quality
  Inspection Template, Item Quality Inspection Parameter and Quick Stock Balance — generated now from the same
  tables (`layouts/stock-tools.ts`).
* **The old site's code:** ERPNext 14.92.14 (the form scripts and controllers of each DocType,
  `public/js/controllers/{buying,stock_controller}.js`, `stock/doctype/packed_item`), read from the public source;
  the add-on's Gate Entry and Purchase Receipt scripts already captured (`docs/purchase/reference/live-capture-2026-11-20`).
* **The old site's data and settings** (row counts, statuses, last use; `tabSingles` Stock Settings, Buying
  Settings, Print Settings; `tabPrint Format`; `tabClient Script`).
* **The live site's served scripts** (fetched 30-11-2026 17:12 IST from the signed-in site by the integrating
  session: `~/Desktop/erpnext-backup-2026-11-30/reference/live-site-2026-11-30/forms/<DocType>.js`, `__js` with the
  add-on's files appended, `__custom_js`, `__list_js`, `__dashboard`). For every DocType of this lane `__custom_js`
  and `__custom_list_js` are empty (no client customisation); the add-on (`pacific_group`) adds scripts to Stock
  Entry, Purchase Receipt, Quality Inspection and Packing Slip (below); Landed Cost Voucher, Stock Reconciliation
  and Material Request run ERPNext's own scripts, as ported.

Legend: **present** (was already here) · **built now** (this lane, 30-11-2026) · **not built** (and why) ·
**needs owner decision** (needs a module this ERP does not hold; what it would take).

## 1. Use on the old site (its final backup, 30-11-2026)

| DocType | Draft | Submitted | Cancelled | Last created | Here before this audit |
|---|---:|---:|---:|---|---|
| Purchase Receipt | 1,229 | 4,400 | 13 | 30-11-2026 | entered (docs/12, 13) |
| Gate Entry | 17 | 4,637 | 77 | 30-11-2026 | entered (docs/13) |
| **Landed Cost Voucher** | 0 | 381 | 1 | **30-11-2026** | **imported, no screen** |
| Material Request | 4 | 4,091 | 50 | 30-10-2025 | entered (round of 26-11) |
| Stock Entry | 69 | 4,364 | 63 | 03-03-2026 | entered: Issue, Receipt, Transfer (round of 26-11) |
| **Quality Inspection** | 116 | 2,241 | 18 | 18-07-2026 | **imported, no screen** |
| **Stock Reconciliation** | 166 | 119 | 20 | 23-12-2024 | **imported, no screen** |
| Delivery Note | 6 | 68 | 3 | 23-12-2024 | read-only |
| **Packing Slip** | 1 | 69 | 8 | 23-12-2024 | **imported, no screen** |
| Defects (add-on) | 26 | — | — | 24-04-2026 | **not imported, no screen** |
| Pick List · Delivery Trip · Quality Inspection Template | 0 | 0 | 0 | never | read-only lists (QIT: none) |
| Quick Stock Balance | (a tool, no records) | | | | **none** |

## 2. The sidebar

| Item | State |
|---|---|
| Stock Transactions card, the seven links in the old order (Gate Entry beside the receipt) | present |
| **Tools card**: Stock Reconciliation, Landed Cost Voucher, Packing Slip, Quality Inspection, Quality Inspection Template, Quick Stock Balance | **built now** (`routes.ts` PURCHASE_MODULES; the old workspace puts it after Serial No and Batch, before Key Reports) |
| Defects (not on the workspace; the search box and the Job Card register reached it) | **built now** at `/purchase/defects`, not in the sidebar, as on the old site |
| The search box (Ctrl + G): "<DocType> List", "New <DocType>", "Find … in <DocType>" for Material Request, Stock Entry, Delivery Note and the Tools card's DocTypes and Defects (before: Purchase Receipt and Gate Entry only) | **built now** (`search/awesome.ts`; New only where records are entered here; the storekeeper's tier only) |

## 3. Purchase Receipt (Thiru R's daily work)

| Area | Old site | State |
|---|---|---|
| List: List View Settings columns, filters, sort, count, Load More, sidebar (Assigned To, Created By, Tags, Edit Filters, Save Filter), likes, Assign To, Apply Assignment Rule, Add Tags, Export | | present |
| List Actions › **Delete** (drafts and cancelled) | delete_bulk | **built now** (through the receipt's own Delete) |
| List Actions › Edit (bulk edit), Print, Submit, Cancel | | not built on this list (its own save and six print formats) — see §11 |
| List ⋯ Import, User Permissions, Role Permissions Manager, Customize, List Settings | Frappe system screens | not built — see §11 |
| Form: every field, tab, depends_on, mandatory, fetch, link filter (the 30-11 definitions equal the capture) | | present |
| Validation: supplier on hold / disabled, posting time and future date, batch and serial refused, PO and rate checks (docs/13 §3) | | present |
| **Validation: Quality Inspection before purchase** (stock_controller.validate_inspection; Stock Settings: "Stop" when not submitted, "Stop" when rejected) | an item with Inspection Required before Purchase (54 items) needs a submitted, accepted inspection on its row | **built now** (`receipt-save.ts` → `quality-inspection.ts receiptInspectionRefusal`; messages as ERPNext's). **A change for the storekeeper:** receipts of those 54 items now stop at Submit until an inspection is made, as on the old site (no such item was received since 06-2025) |
| Row's Quality Inspection link: submitted inspections of this item, naming this receipt or none (quality_inspection_query) | | **built now** |
| Draft: **Create › Quality Inspection(s)** (transaction.js: "Select Items for Quality Inspection", Sample Size, "All items in this document already have a linked Quality Inspection.", sample above accepted refused) | | **built now** (`QualityInspectionsDialog.tsx`) |
| Draft: **Get Items From › Purchase Order** ("Please Select a Supplier"; the supplier's submitted POs, not Closed/On Hold, < 99.99 % received; an empty first row removed) | | **built now** (`ReceiptDraftTools.tsx`, `receipt-copy.ts`) |
| Draft: Get Items From › Purchase Invoice | | needs owner decision (§10) |
| Draft ⋯: Print, **Duplicate**, Copy to Clipboard, Reload, **Delete**, New Purchase Receipt | | **built now** (Delete refused while a voucher, inspection, return, amendment, stock entry or gate entry names it: Frappe's link check) |
| Submitted: View › Stock Ledger; Status › Close / Re-open; Create › Purchase Return, Make Stock Entry; ⋯ | | present |
| Submitted ⋯ **Duplicate** | | **built now** |
| Submitted: View › Accounting Ledger, Asset, Asset Movement; Create › Purchase Invoice, Retention Stock Entry, Subscription | | needs owner decision (§10) |
| Cancelled: **Amend** ("<name>-1", amended_from), ⋯ Duplicate, Delete | | **built now** (`receipt-save.ts amendFrom`, `ReceiptCancelledActions.tsx`) |
| Connections, GST Breakup, timeline, sidebar, print (6 formats equal the old site's) | | present |
| Submit / cancel posting (FIFO ledger, bins, PO received, gate entry Inward No, last purchase rate) | | present (`npm run golden:ledger`) |
| Landed cost on the receipt's valuation | | **built now** with the voucher (§5) |
| ⋯ Email, Links, Rename, Customize | | Email: lane 6; Links / Rename / Customize: not built — see §11 |

## 4. Gate Entry (the add-on)

| Area | State |
|---|---|
| List (old list view, width-dependent columns), form, PO picker, rows from the PO, Bal Qty, Create › Purchase Receipt, Inward No, states and buttons, Amend once, Delete, GATE ENTRY PRINT | present (docs/13 §2) |
| The 30-11 definition (fields, naming series GE-25-26-.##### / GE-.{financial_year}.-.#####) | equal to the capture |
| Notifications "… Is Saved", "… Is Submitted" | lane 6 |
| Standard print | not built: its print view offers GATE ENTRY PRINT only (Gate Entry has its own pages, outside the generic print route); the checklist's "Standard pending" stands |
| Rename (allow_rename was on for Gate Entry) | not built — see §11 |
| "Gate Entry Reciept wise" query report | not built (docs/13: an unfiltered join of 159,052 rows; not a Stock card link) |

## 5. Landed Cost Voucher — built now

The most used of the missing screens: Thiru R entered one every few days (381 submitted; the last on 30-11-2026),
each spreading freight, insurance, shipping or transport over a receipt's rows **by Amount** (all 382).

| Area | Old site (landed_cost_voucher.py / .js) | State |
|---|---|---|
| List, form, sidebar, likes, collab, timeline, print (Standard), Duplicate, Amend, Delete | Frappe's | **built now** (generic screen over the imported tables; `doc/tool-screens.ts`) |
| Receipt Document: a submitted Purchase Receipt of the company (set_query); Supplier, Posting Date, Grand Total fetched | | **built now** (lookup `submittedReceipt`; the server fetches the three again on save) |
| Receipt Document Type "Purchase Invoice" | | refused in words: Purchase Invoice is not held (§10) |
| **Get Items From Purchase Receipts** (get_pr_items: stock or fixed-asset rows; rate and amount in company currency; the row's cost center, else the company's) | a Button field | **built now** (in the toolbar: `StockToolActions.tsx`) |
| Charges: account currency, exchange rate, Amount (Company Currency); Total Taxes and Charges | init_landed_taxes_and_totals | **built now** |
| Distribute by Qty / Amount / by hand; the last row takes the rounding; "It's not possible to distribute charges equally when total amount is zero…" | set_applicable_charges_on_item | **built now** — **370 of the old site's 382 vouchers reproduce to the paisa**; the 12 others are 2024's, made at the site's earlier precision of 2 (`tests/purchase/stock-tools.test.ts`) |
| Validation: "Please enter Receipt Document", "… must be submitted", "Item must be added using 'Get Items from Purchase Receipts' button", "Item Row … does not exist in above … table", "Row …: Cost center is required…", receipt row must still exist | | **built now** |
| On submit: one charge only when by hand; "Total Applicable Charges … must be same as Total Taxes and Charges" (a difference under 2 in the last place goes to the last row) | validate_applicable_charges_for_item | **built now** |
| **Submit / Cancel: the receipt rows' Landed Cost Voucher Amount and Valuation Rate, then the receipt's stock ledger cancelled and posted again at the new rate, later entries valued again, bins refreshed** | update_landed_cost | **built now** (`stock/landed-cost.ts`). Checked against the old data: the landed amount of **381 / 381** receipts and the valuation rate of **380 / 381** (one differs in the 6th decimal) reproduce; PR/25-26/MM-03481 + MAT-LCV-2026-00064 → 619.444444, as the old MAT-SLE-2026-03688 |
| Receipt Cancel refused while a submitted voucher holds it | | present |
| Fixed-asset rows ("There are only 0 asset created…") | | refused (no Asset is held) |
| A **return** receipt as Receipt Document | | refused in words: a return posts its own way (out at the returned receipt's rate); no voucher on the old site named a return |
| Every old receipt with a submitted voucher posted its ledger at the row's valuation rate | | checked: **381 / 381** active entries' incoming rate = the row's valuation rate, the rule the repost follows |
| A receipt with batch or serial numbers | | refused in words (its posting carries them; not posted by this module) |
| Accounting entries (make_gl_entries) | | needs owner decision (§10, docs/12 decision 3) |

## 6. Quality Inspection — built now

2,375 on the old site, every one against a Purchase Receipt ("Incoming"), one per receipt row; readings were the
add-on's bag weights ("Pass", Status Yes, numeric, no readings typed: 32,786 of 32,786 Accepted).

| Area | Old site | State |
|---|---|---|
| List, form (the add-on's Bag Weight, Rate, Status, Location columns), sidebar, timeline, print (Standard), Duplicate, Amend, Delete | | **built now** |
| Inspected By defaults to the signed-in user (default "user"); Report Date today; Status Accepted; series MAT-QA/24-25/ in its date's financial year | | **built now** (the "user" default is applied to every new form: `DocPages.tsx`) |
| Reference Name: a Purchase Receipt or Stock Entry not cancelled; Item: the reference's rows still without an inspection, inspected before purchase (item_query); Batch by item | | **built now** (lookups `qiReference`, `qiItem`) |
| Reference types Purchase Invoice, Delivery Note, Sales Invoice, Job Card | | refused in words (not held) |
| Readings from the item's Quality Inspection Template when none are given (get_item_specification_details) | | **built now** |
| Each reading's status (inside Min–Max / Value = Reading Value, unless set by hand) and the inspection's ("Rejected" when any reading is) | inspect_and_set_status | **built now** |
| The add-on's qc.js: a reading's Status or Bag Weight re-sets the Sample Size (the sum of the bag weights when Status is "Yes", else the Sample Size less that bag) | **built now** (`tool-form.ts toolCellAfterChange`, from the live script) |
| Acceptance formula (Python, frappe.safe_eval) | | not built: never used (0 readings); such a reading keeps its status |
| Before submit: "Row #…: Status is mandatory" | | **built now** |
| Submit / Cancel: the reference's rows of this item get / lose this inspection; the reference's Last Updated On moves | update_qc_reference | **built now** |
| Delete of a draft: ERPNext 14's on_trash blanked every row of the item on the reference (an upstream bug) | | not reproduced: a draft is linked from nothing, so nothing is cleared |
| Create from the receipt (Create › Quality Inspection(s)) and the enforcement at the receipt's Submit | | **built now** (§3) |

## 7. Stock Reconciliation — built now

305 on the old site, all **Opening Stock** (last 23-12-2024); 503 of their 1,384 rows were slabs with batch or serial
numbers from the Job Card register.

| Area | Old site (stock_reconciliation.py / .js) | State |
|---|---|---|
| List, form (the add-on's required Supplier and Description), sidebar, timeline, print, Duplicate, Amend, Delete | | **built now** |
| Fetch Items from Warehouse (Warehouse, Item Code, Ignore Empty Stock; the warehouse and those under it; the table replaced) | get_items | **built now** |
| A row's item or warehouse fills its current qty, rate and amount at the posting moment | get_stock_balance_for | **built now** |
| Validation: rows with no change removed ("None of the items have any change in quantity or value."), duplicates, end of life, disabled, not a stock item, warehouse, both empty, negative qty or rate, a rate found when only qty is given (stock, then a buying Item Price in INR, then the item's), Difference Account (default Stock Adjustment), "Difference Account must be a Asset/Liability type account…" for Opening Stock, amounts and differences | | **built now** |
| Submit: the warehouse set to the row's qty at its rate (one FIFO lot), later entries valued again, bins refreshed; "Valuation Rate required…" | update_stock_ledger | **built now** (the ledger engine's reconciliation, proven by `golden:ledger`; `PostEntry` now carries the target qty and rate) |
| Cancel: entries cancelled and reversed, later ones valued again | | **built now** |
| View › Stock Ledger | stock_controller.js | **built now** |
| Batch and serial-numbered rows | | refused in words (as the receipts refuse them) |
| Scan barcode | | not built — see §11 |
| Accounting entries | | needs owner decision (§10) |

## 8. Material Request and Stock Entry (entered since 26-11-2026)

| Area | State |
|---|---|
| Material Request: list, form, Stop / Re-open, Create › Purchase Order / Issue Material / Material Transfer / Material Receipt, Amend, Duplicate, Delete, print, status recompute (4,091 / 4,091) | present |
| Material Request: **Connections** tab (material_request_dashboard.py: Reference — Sales Order, Request for Quotation, Supplier Quotation, Purchase Order; Stock — Stock Entry, Purchase Receipt, Pick List; Manufacturing; Internal Transfer; Accounting Dimensions) | **built now** (`stock/txn-connections.ts`; it was an empty tab) |
| Material Request: **Get Items From › Product Bundle** (buying.js: Product Bundle, Quantity 1, Get Items; each bundle item × the quantity with the item's values; an empty first row removed) | **built now** (`StockToolActions.tsx`, `stock-txn-maps.ts`; the old site held no bundle) |
| Material Request: Get Items From › Bill of Materials, Sales Order; Create › Pick List, Material Transfer (In Transit), Request for Quotation, Supplier Quotation, Work Order | needs owner decision (§10): BOM, Sales Order, Work Order, RFQ / Supplier Quotation are not held; In Transit was never used (0 entries "Add to Transit") |
| Stock Entry: Material Issue / Receipt / Transfer, FIFO posting, cancel, View › Stock Ledger, print, Create from a request or a receipt | present |
| Stock Entry: **Get Items From › Material Request** ("Select Material Request": Purpose Material Transfer / Material Issue / Customer Provided; submitted, not Transferred, Issued, Cancelled or Stopped; rows added; 7,196 of the old 11,227 entry rows came from a request) | **built now** |
| Stock Entry: **Create › Material Request** on a draft (the entry's rows: item, name, UOMs, factor, group, description, image, qty, source warehouse) | **built now** for a saved draft (`/purchase/material-requests/new?from_stock_entry=`); an unsaved entry is saved first |
| Stock Entry: Get Items From › Purchase Invoice, Transit Entry, Expired Batches, Bill of Materials; End Transit; Create › Quality Inspection(s) (inspection_required); Manufacture / Work Order purposes | needs owner decision (§10) / never used: transit 0, inspection required 0, batches refused |
| Stock Entry's custom Material Transfer link, WO Qty, Supplier, Fetch Serial No (add-on) | fields present; the add-on's script (live, 30-11-2026) uses them only for Manufacture entries of a Work Order (transfer rows, slab serial numbers) and for batch queries — both not entered here (Work Order; batch items refused) |
| The add-on's Scan Barcode on Stock Entry (it read a receipt's QR label "PUR-ORD-YYYY-NNNNN-None-<supplier>-<item>-<batch>-<bag>" and asked the server for the bag's quantity) | not built: it matched only the 2023–24 PO numbers (PUR-ORD-YYYY-NNNNN; today's are PUR-ORD/26-27/…), its server method `get_order_info` was never obtainable, and it put a batch on the row, which Stock Entry here refuses |

## 9. Delivery Note, Packing Slip, Pick List, Delivery Trip, Quality Inspection Template, Quick Stock Balance, Defects

| Item | State |
|---|---|
| Delivery Note: list and every record, read-only; **printer icon on the read-only form** | present; print icon **built now** (all read-only screens) |
| Delivery Note: **Connections** tab (delivery_note_dashboard.py: Related, Reference, Returns, Subscription, Internal Transfer) | **built now** (it was an empty tab) |
| Delivery Note entry (customer, selling price list, sales taxes, e-way bill fields, stock out) | needs owner decision (§10) |
| **Packing Slip**: list and every record (78; the add-on's slab, crate and sample tables), read-only, Standard print | **built now** (read-only) |
| Packing Slip entry and its nine print formats (Packing Slip List, Sale Pack List …) | needs owner decision: a slip is made from a **draft Delivery Note** (§10); the formats are in the backup's `tabPrint Format` |
| Pick List, Delivery Trip: lists (never used) | present |
| **Quality Inspection Template**: list and form (name, parameter table), entered | **built now** (never used on the old site; hidden on the inspection by a property setter). Its dashboard (Quality Inspection by template) is not drawn: the form has no Connections tab and no inspection ever named a template |
| **Quick Stock Balance**: Warehouse, Date, Item Barcode, Item Code → Item Name, Description, Image, Available Quantity, Stock Value; "Please enter Warehouse and Date"; "Stock Balance Report"; never saved | **built now** (`/purchase/quick-stock-balance`; a barcode answers "Invalid Barcode…": the old site held none) |
| **Defects** (add-on): list and form (Defects, Enabled), entered; the 26 old records | **built now**; the records load with **scripts/0182** (data only, not run) |

## 10. Needs an owner decision

Each needs a module this ERP does not hold. Half-building any of them would post figures nobody can reconcile.

| What | Where it shows | What it would take |
|---|---|---|
| **Purchase Invoice** (1 on the old site) | PR Create › Purchase Invoice, Get Items From › Purchase Invoice; LCV against an invoice; SE Get Items From › Purchase Invoice | The Accounts module's invoice (the ERP's Finance has its own payables): decide whether receipts bill into Finance's AP or into a Purchase Invoice here; then per_billed, status To Bill → Completed, and the LCV's invoice branch |
| **Accounting entries** (GL Entry 18,860 on the old site) | View › Accounting Ledger on PR, SE, SR, LCV; the vouchers' GL postings | A general ledger (docs/12 decision 3: kept in the backup only) |
| **Selling** (Sales Order, Delivery Note, Pick List, Delivery Trip, Packing Slip entry) | MR Get Items From › Sales Order; Delivery Note and Packing Slip entry | The ERP's Commercial module already raises the company's invoices and packing lists; entering Delivery Notes here would keep stock twice (docs/12 decision 5) |
| **Manufacturing** (BOM, Work Order, Job Card) | MR Get Items From › BOM, Create › Work Order; SE Manufacture purposes, Expired Batches; the slab register (Defects' user) | The plant modules (Mixer, Press…) hold production; docs/12 decision 4 |
| **Assets, Subscriptions, Retention samples, RFQ / Supplier Quotation** | PR View › Asset / Asset Movement, Create › Retention Stock Entry / Subscription; MR Create › RFQ / Supplier Quotation | Never used on the old site (0 retention items, 0 subscriptions, 1 RFQ, 0 supplier quotations) |

## 11. The Frappe system screens on every list and form

| Item | State |
|---|---|
| List ⋯ **User Permissions, Role Permissions Manager, Customize** (Customize Form) | not built: Frappe's own permission and DocType editors; here access is `access.ts` by role and forms are the captured definitions — an owner decision only if the store is to customise forms itself |
| List ⋯ **Import** (Data Import) | not built: the old records are loaded by the module's importer and top-up; a general CSV import is a project of its own |
| List ⋯ **List Settings** (columns per DocType) | not built: the lists keep the old site's own settings (Purchase Receipt's) and Frappe's width rule |
| List Actions › **Edit** ("Bulk Edit": Field, Value, Update), **Print** (Standard, each from a new page), **Submit**, **Cancel** ("… {n} documents?") | **built now** on every list drawn from its definition (`DocBulkDialog.tsx`, `doc/bulk-edit.ts`, `stock-tool-actions.ts bulkDocAction`, `api/purchase/doc-print-multi`): Edit, Submit and Cancel on the DocTypes entered here, each record through its own save / Submit / Cancel (a refusal is listed by record, the others go through); Print on all of them, the read-only ones included. The Purchase Receipt and Gate Entry lists (their own forms) keep Export, Assign To, Tags and Delete; their bulk Edit / Print / Submit / Cancel are not built (each has its own save and print formats) |
| Form ⋯ **Links** (Frappe's "Links" dialog of linked documents) | not built: Connections already lists what links to a receipt |
| **Scan Barcode** (un-hidden by property setters on Purchase Receipt, Material Request, Stock Entry; also on Stock Reconciliation) | not built: ERPNext 14's scan_barcode looks up an Item Barcode, then a Serial No, then a Batch — the old site held no Item Barcode, and serial- and batch-numbered items are refused by every stock form here, so a scan could add no row these forms accept (the old site's rows carry a barcode on 0 receipt rows and 19 stock entry rows, all from 2024–25) |
| **Stock Settings › Auto Insert Price List Rate If Missing** (on: a receipt's rate made an Item Price) | not built in this lane: lane 4 ports it as `stock-settings.ts autoItemPrice()`; the integrator wires it into `receipt-save.ts` (and the PO save) once both branches meet |
| **Stock Settings › Quality Inspection actions** | enforced as the old site's values, **Stop / Stop**, in code (`quality-inspection.ts`); once lane 4's Stock Settings page makes them editable, read them from there |
| **Over Delivery/Receipt Allowance** (0 %, with Accounts User allowed past it) | as before (docs/13 §3: not capped; the role allowed past it was the storekeeper's); **Over Transfer Allowance** on a request's Stock Entry: present (`refreshMaterialRequestsOrdered` overLimit) |
| Form ⋯ **Rename** | the old site allowed it only on Gate Entry, Defects and Quality Inspection Template (allow_rename; every transaction here had it off): not built — a Gate Entry's name is on its receipt and in the timelines, and Defects / QI Template names are used by nothing held here |
| **Version history of draft edits** (track_changes on Purchase Receipt, Stock Entry, Stock Reconciliation, Landed Cost Voucher) | Purchase Receipt present; Stock Entry, Stock Reconciliation and Landed Cost Voucher **built now** (`doc-save.ts` TRACK_CHANGES) |

## 12. Code, tests, scripts

* Screens: `doc/tool-screens.ts` (the six), `doc/layouts/stock-tools.ts` (three generated layouts), `routes.ts`
  (Tools card), `like-rules.ts`.
* Rules: `stock/landed-cost-rules.ts` + `landed-cost.ts`, `stock/quality-inspection-rules.ts` +
  `quality-inspection.ts`, `stock/stock-reconciliation.ts`, `stock/quick-stock-balance.ts`,
  `stock/stock-txn-maps.ts`, `stock/receipt-copy.ts`; the generic save dispatches through `stock/tool-hooks.ts`;
  the forms' browser rules `stock/tool-form.ts`; the readers the actions call `stock/tool-reads.ts`.
* UI: `components/purchase/stock/{StockToolActions,QualityInspectionsDialog,QuickStockBalanceForm,ReceiptDraftTools,ReceiptCancelledActions}.tsx`;
  actions `app/purchase/stock-tool-actions.ts`.
* Tests: `tests/purchase/stock-tools.test.ts` (the old vouchers' figures, the receipt's re-valuation, QI and SR
  rules, the screens, the script), and the pinned lists in `nav`, `stock-screens`, `lookup-access`,
  `tests/purchaseWriteSeam.test.ts`.
* **What did not run here:** the golden checks (`purchase:golden*`) and `purchase:check:*` need a database loaded from the old site's backup, which this Mac does not have; the ledger engine is unchanged (one optional field on `PostEntry`, read only for a reconciliation). The new postings were run end to end on a scratch local database (`tests/purchase/stock-tools-db.test.ts`, 5 cases). No screen was opened in a browser (no dev server in this lane). `bulkDocAction` and the multi-print route have no test of their own (they call each record's tested save, submit, cancel and print).
* **scripts/0182-purchase-defects.sql** — data only (the 26 Defects), idempotent, one action_log row; rehearsed on
  a scratch local database (26, then 0 and no second log row). **Not run.** No schema change; 0183 unused.
