# Section-by-section replication checklist

**Started:** 26-11-2026 · **Asked by the owner (26-11-2026):** "make our Procurement ERP work as close to 100 %
identical to the original website as possible … one section at a time … maintain a record of completed and pending
sections." This file is that record. Each section is compared with the old site (signed in, read-only), the
differences are built, and the section is tested here before the next one starts.

What is compared for every section: the list (columns, filters, sort, counts, actions), the new / edit form, the
record's own page, every page a click on an ID, name, supplier, item or title opens, the buttons and menus, and the
**print view** (formats, Full Page, Refresh, PDF, Print).

## Cross-cutting work

| # | Item | State |
|---|---|---|
| X1 | **Financial-year numbers** (owner, 26-11-2026): a new document's number carries the financial year of its own date — PUR-ORD/26-27/…, PR/26-27/MM-…, GE-26-27-…; from 01-04-2027 …/27-28/…. FY 2026-27 continues the 25-26 count (next PO PUR-ORD/26-27/02563); every later year restarts at 00001. Old numbers stay as they are. Calendar-year series (MAT-MR-2026-…, MAT-SLE-2026-…, MAT-LCV-2026-…) were not financial-year series on the old site and stay calendar-year. **Built 26-11-2026** (`lib/purchase/financial-year.ts`, `series-counter.ts`): PO (PO Date), Purchase Receipt (Posting Date), Gate Entry (Gate Entry Date; its Financial Year field too), and the generic save (Stock Entry "MAT-STE/24-25/", Delivery Note "DN/24-25/", Quality Inspection "MAT-QA/24-25/" once they are entered here). The forms' Series offer this year's series. Checked in a rolled-back transaction: PUR-ORD/26-27/02563, PR/26-27/MM-03462, GE-26-27-03526; dated 02-04-2027 → PUR-ORD/27-28/00001; back-dated to 20-03-2026 → PUR-ORD/25-26/02563. Tests: `tests/purchase/financial-year.test.ts`. **30-11-2026, owner: "all FY accordingly (in all previous records also)"** — the existing records were renamed to their own date's financial year, number kept (PUR-ORD/25-26/02562 dated 24-11-2026 → PUR-ORD/26-27/02562): 5,106 documents (1,128 POs, 1,618 receipts, 1,517 gate entries, 580 stock entries, 263 quality inspections) and 32,414 linked values (receipts' and gate entries' POs, ledger vouchers, timelines, landed costs…), in one transaction (`npm run purchase:rename:fy -- --apply`; backup before it in `data/db-backups/`). 113 records near the April 2025 switch keep their names, because the old site restarted its count then and their year's name is another document's (owner's choice): 110 gate entries GE-24-25-01024…01136 and GE-25-26-00269, PR/25-26/MM-00257, PUR-ORD/24-25/00520 and 00638. Counters: next PUR-ORD/26-27/02563, PR/26-27/MM-03462, GE-26-27-03333, MAT-STE/26-27/04486 (Stock Entry never left MAT-STE/24-25/ on the old site: its count is carried from the latest earlier year). The print checks map names back to the old site's (`scripts/purchase/old-names.ts`). The rename must be run again after any new import of the old site's backup. | ☑ |
| X2 | **Print view** as the old one: Print Format, Language and Letter Head choices, the three print options, Full Page, Refresh, back to the form, ⋯ (Full Page, PDF, Refresh), Print. | ☑ for receipts (`components/purchase/print/PrintScreen.tsx`); the other sections take it as their print is built |
| X3 | **Frappe's "Standard" print** for every DocType (the old site offered it on all of them), drawn from the captured form layouts. | ☑ engine (`print/standard-print.ts`: Frappe 14.101.1's standard.html and ERPNext 14.92.14's includes, run as they were; the old print stylesheet, `print-bundle-css.ts`); live for receipts and POs; the other sections take it as their print view is built |
| X4 | **Every lookup list complete where the old one was** (owner, 26-11-2026: Payment Terms Template showed only 20): Payment Terms Template (219), Payment Term (206), Terms and Conditions (118) list everything, by name, each typed word matched. | ☑ |
| X5 | **Collaboration on every list** (owner, 26-11-2026: "Build all of them"), as Frappe 14.101.1 had it: Actions › **Assign To** ("Add to ToDo": Assign to me, Assign To, Complete By, Priority, Comment; "Already in the following Users ToDo list"; the record's timeline notes it), **Apply Assignment Rule** (the old site had no rules, so it assigns nothing, as there), **Add Tags**; each row's assignee avatars (a click filters by the user); the **list sidebar** — Filter By (Assigned To, Created By, Edit Filters → "Select Filters" with the DocType's Select / Link / Data / Int / Check fields; counts under the list's other conditions, "Me" first, Search), Tags (counts, "No Tags"), Show / Hide Tags, Save Filter ("Press Enter to save", "Duplicate Filter Name", Is Global for managers, Hide / Show Saved, × with its confirm); ≡ beside the title and ⋯ › Toggle Sidebar. The filters "Assigned To" (_assign) and "Tags" (_user_tags) in the builder. Tables `purchase_assignments`, `purchase_tags`, `purchase_saved_filters` (start empty: the old site had 0 to-dos and 0 tags). Code: `lib/purchase/collab/`, `app/purchase/collab-actions.ts`, `components/purchase/collab/`. Checked 26-11-2026 against the old site: the PO sidebar's Created By counts, the receipt's Edit Filters fields (67, the same list). Where it differs: the PO list's Edit Filters offers the 15 PO fields this list filters by, not all 61 (a value picked on another could not be applied); the chosen Filter By fields and the sidebar's hidden state are kept in the browser (Frappe kept the first in the user's settings); no bell notification to the assignee (this ERP has no bell). | ☑ |

## The old site's print formats (read 26-11-2026)

| DocType | Formats on the old site (default first) | Here |
|---|---|---|
| Purchase Order | PDF PO (default), Standard, Test Future Lab PO, tecnosint, PURCHASE ORDER TEMPLATE, Purchase Order Print, Purchase Order 2025, Purchase Order, PO print format, Import PO, Future Lab PO, Drop Shipping Format | **all 12**, each run from its own template; every format of four POs (02512 GST, 02510 IGST, 02263 USD import, 02560) equals the old site's output (`npm run check:po-prints`, 48 / 48). The print view as the old one. The server PDFs of docs/07 stay for the emails. |
| Purchase Receipt | QR Codes (default), Standard, Test PR, Purchase Receipt PF, Puchase Receipt Format, Goods Receipt | **all 6**, equal to the old site's own output for MM-03457 and MM-00407 (`npm run check:receipt-prints`, 12 / 12) |
| Gate Entry | Standard, GATE ENTRY PRINT | GATE ENTRY PRINT (drawn by hand); to run as its template; Standard pending |
| Pick List | Standard, Pick List | pending |
| Supplier | Standard, IRS 1099 Form | pending |
| Every other DocType below | Standard | pending (X3) |

## Sections

State: ☐ not compared yet · ◐ compared, differences being built · ☑ equal to the old site (tested).

### Buying

| Section | List | Form / new | Record & links | Print | State |
|---|---|---|---|---|---|
| Purchase Order | old list (docs/05); columns by width (25-11) | docs/06 | | 1 + 4 of 12 formats | ☐ |
| Supplier | old list view (25-11) | docs/09 | | Standard, IRS 1099 Form pending | ☐ |
| Item | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Address | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Contact | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Purchase Taxes and Charges Template | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Payment Terms Template | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Payment Term | old list view (25-11) | docs/09 | | Standard pending | ☐ |
| Terms and Conditions | old list view (25-11) | docs/09 | | Standard pending | ☐ |

### Stock › Items and Pricing

| Section | List | Form / new | Record & links | Print | State |
|---|---|---|---|---|---|
| Item | (as Buying › Item) | | | | ☐ |
| Item Group | old list + tree (docs/14) | editable | | Standard pending | ☐ |
| Product Bundle | old list view | editable | | Standard pending | ☐ |
| Price List | old list view | editable | | Standard pending | ☐ |
| Item Price | old list view | editable | | Standard pending | ☐ |
| Shipping Rule | old list view | editable | | Standard pending | ☐ |
| Pricing Rule | old list view | editable | | Standard pending | ☐ |
| Item Alternative | old list view | editable | | Standard pending | ☐ |
| Item Manufacturer | old list view | editable | | Standard pending | ☐ |
| Customs Tariff Number | old list view | editable | | Standard pending | ☐ |

### Stock › Stock Transactions

| Section | List | Form / new | Record & links | Print | State |
|---|---|---|---|---|---|
| Material Request | old list view | read-only (entry: owner decision 5) | | Standard pending | ☐ |
| Stock Entry | old list view | read-only (decision 5) | | Standard pending | ☐ |
| Delivery Note | old list view | read-only (decision 5) | | Standard pending | ☐ |
| Gate Entry | old list view (25-11) | docs/13 | | GATE ENTRY PRINT; Standard pending | ☐ |
| Purchase Receipt | old list view (25-11) | docs/12, docs/13 | | 5 of 6 formats | ☐ |
| Pick List | old list view | read-only | | Pick List, Standard pending | ☐ |
| Delivery Trip | old list view | read-only | | Standard pending | ☐ |

### Stock › Stock Reports

| Report | Equal to the old answers | State |
|---|---|---|
| Stock Ledger | 22,646 rows (docs/14) | ☐ (screens to compare) |
| Stock Balance | 4,430 / 4,238 rows | ☐ |
| Stock Projected Qty | 4,682 rows | ☐ |
| Stock Summary | | ☐ |
| Stock Ageing | 4,193 rows | ☐ |
| Item Price Stock | 5,353 rows | ☐ |
| Warehouse Wise Stock Balance | 29 rows | ☐ |

## Log

* 26-11-2026 — both sites open for comparison; the old site's print formats listed; X1 decided by the owner and built;
  the receipt's print view rebuilt as the old one (X2); its five formats checked against the old site's output.
* 26-11-2026 — Standard print (X3); all six receipt formats and all twelve PO formats equal the old site's; the terms
  lookups complete (X4). The old PO list read: ⋯ menu Refresh, Close, Reopen, Import, User Permissions, Role
  Permissions Manager, Customize, Toggle Sidebar, List Settings; Actions Approve, Reject, Purchase Invoice, Purchase
  Receipt, Advance Payment, Export, Assign To, Apply Assignment Rule, Add Tags, Print — next.
* 26-11-2026 — PO list: ⋯ Refresh first; Actions › Purchase Receipt (one receipt per ticked PO, the old job's
  messages). X5 built: Assign To, Apply Assignment Rule, Add Tags, avatars, the list sidebar and Toggle Sidebar on the
  PO list and every Stock / Buying list. Still to build from the old PO menus: Import, User Permissions, Role
  Permissions Manager, Customize, List Settings; Actions › Purchase Invoice and Advance Payment (accounting).
* Note on the old PO print: its on-screen preview showed whole numbers as "35" (it sent the form's numbers from the
  browser); its Print, Full Page and PDF reloaded the PO and printed "35.0". This ERP prints as the old Print did.
* 26–30-11-2026 — owner's list of 7 (Material Request, Stock Entry, Item Group, Item Price, Stock Ledger, Gate Entry items, Purchase
  Receipt page): **Material Request** entered here (Add, Submit, Cancel, Stop / Re-open, Amend, Duplicate, Delete, Standard print equal
  to the old site's, Create › Purchase Order / Issue Material / Material Transfer / Material Receipt; all 4,091 submitted requests
  recompute to the stored status, % Ordered and Completed Qty). **Stock Entry** entered here for Material Issue, Receipt and
  Transfer (FIFO rates, ledger posting and cancel checked; Manufacture / Work Order entries and batch or serial items refused, not held
  here), View › Stock Ledger, print. **Item Group** opens as its list (Tree in List View). **Every form**: the old left sidebar (Assigned
  To, Attachments, Tags, likes, comments), every tab Frappe showed, Save on saved masters, Print and Duplicate in ⋯, checkbox
  descriptions. **Stock Ledger**: Balance Serial No and Project columns, Brand / Project / Include UOM / Valuation Field Type filters,
  ↻ and ⋯ (Refresh, Print, PDF, Export) on every stock report; golden 22,646 / 22,646. **Gate Entry items**: equal to the old table
  (columns and row fields checked on a 7-row entry); the sidebar added. **Purchase Receipt page**: sidebar, View › Stock Ledger; its
  print view already had all 6 formats. **Financial year**: every record renamed to its own date's year (X1).
* Still open from the old menus: Purchase Receipt's Status › Close and Create › (Purchase Return, Make Stock Entry, Purchase Invoice,
  Retention Stock Entry, Subscription); ⋯ Email, Links, Rename, Customize; Material Request's Get Items From (Product Bundle; BOM and
  Proforma Invoice are not held here); Stock Entry's Get Items From and Create › Material Request; the list ⋯ items Import, User
  Permissions, Role Permissions Manager, Customize, List Settings; Actions › Edit (bulk edit) and Print on the Stock lists.
* 30-11-2026 — FINAL PASS (owner: "conduct one final, thorough comparison … Do not wait for me to identify missing features"):
  the comparison and what it built are in docs/purchase/16-final-audit-buying.md, 16-final-audit-stock-masters.md and
  16-final-audit-stock-transactions.md (every section: present / built / not built and why), with 16-create-new-links.md,
  16-gstin-autofill.md and 16-notifications.md. The open items listed above are covered there.
* 04-12-2026 — PO printing (owner: the print page often failed to load; a changed supplier still printed the old one;
  the right border was cut on paper). **Paper**: the formats' Bootstrap rows reach 12–28px past the 180 mm they are laid
  out in, and the 15 mm page margin cut them (the old site's own PDFs were cut the same way: "… PRIVATE LIMI"). Now 7 mm
  page margin + 8 mm room each side (`print/receipt-print.ts` PAGE_PRINT): the content is laid out in the same 180 mm,
  not scaled, and prints whole, as the screen preview shows it; checked with Chrome's print on all 12 PO and 6 receipt
  formats (ink 7.9–202.3 mm on A4). **Old supplier**: the print reads the saved PO; Print now refuses a form with unsaved
  changes, and Save waits for a supplier's fetched address (saved halfway, the PO kept the old supplier's address,
  printed as "To : ABC-Billing"). **Loading**: the print frame is drawn once the page runs (a frame loaded before that was
  never measured), asked afresh each time, retried once if empty or 20 s late, then a Retry; Print waits for it.
  ⋯ › PDF downloads the server's sheet for the five formats that have one (docs/07).
  **The sheet on paper** (owner, same day: "Use the PDF sheet"): in those five formats (PDF PO, Import PO, PO print
  format, Purchase Order 2025, PURCHASE ORDER TEMPLATE) the print view shows the server's PDF sheet itself and Print
  prints it, so paper, download and email are one sheet (ink 15.0–194.7 mm on A4, one page). It is fetched afresh
  (no-store) and shown from memory; a refusal (cancelled PO) is said in its place; a browser that will not print a framed
  PDF (Firefox) gets it in a new tab. The other seven formats print the HTML page as above (`PrintScreen` sheetFormats).
* 07-12-2026 — **PURCHASE ORDER TEMPLATE on paper and the PO's typed fields** (owner: "the entire right-side border
  gets cut off … restore the previous correct professional layout"; "SGST %, CGST %, IGST % … cannot be edited").
  **The sheet** (`pdf/layouts/template.ts`, docs/07 §4): the 04-12 switch to the PDF sheet showed this format as the old
  wkhtmltopdf sheet, whose order-details grid lost its right-hand column. It is now drawn as the template lays it out
  (the Chrome page the print view showed before 04-12), every rule closed inside A4's 15 mm margins, one page for
  02510 as before. Owner's corrections the same day: FOR PACIFIC … / AUTHORISED SIGNATORY at the bottom right, no
  REMARKS, four notes (the "REFER TO ANNEXURE" one left out). Our address prints "From :" on all five sheets (owner,
  1 Dec). **The form** (docs/06 §2): the add-on's six GST columns, HSN/SAC, a tax row's Amount (it makes the row Actual)
  and Service Price can be typed on a draft; saved, printed, and kept by the server's own recalculation. Schema: one
  column, `purchase_order_items.addon_gst_typed` (migration 20261207100000; Main ERP `scripts/0185-…`, not run).
  Later the same day (owner: the edited CGST, SGST, IGST must be reflected "in the Purchase Taxes and Charges table, tax
  amounts, and final PO totals"): a typed GST is charged on the tax rows of its type, so the taxes, totals, GST details
  and the PDF follow; a typed GST with no tax row of its type is refused; a rate every item shares becomes the rows'
  Tax Rate (docs/06 §2). Golden check unchanged.
