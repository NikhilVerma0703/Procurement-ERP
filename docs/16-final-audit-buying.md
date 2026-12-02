# Final audit: the old site's Buying workspace against the Procurement ERP

**Asked by the owner (30-11-2026):** "conduct one final, thorough comparison of the entire original website against our
Procurement ERP … every section, subsection, nested page, form, dropdown, button, menu, field … Do not wait for me to
identify missing features individually … Preserve all existing data … Do not rebuild anything from scratch."

This file is the Buying lane of that audit (lane `audit-buying`, branch `lane/audit-buying`, cut from main `fad875b3`).
Other lanes cover Stock, the link fields' "+ Create a new …", Supplier creation and GSTIN, and the e-mail
notifications. Item, Item Price, Price List, Product Bundle, Item Group, Promotional Scheme and Pricing Rule (lane 4),
and Material Request and Purchase Receipt (lane 5), are on the old Buying workspace too. Here they appear only as links
on the Buying menu.

## How it was compared

**The old site's definitions.** The owner's backup of 30-11-2026, loaded locally (`erpnext_backup_test`, schema
`erpnext_legacy`). Read from it:
* `tabDocType`, `tabDocField`, `tabCustom Field`, `tabProperty Setter`, `tabSingles`;
* the Buying workspace (`tabWorkspace Link`, `tabWorkspace Shortcut`, `tabWorkspace Chart`);
* the Buying dashboard (`tabDashboard Chart*`, `tabNumber Card*`);
* `tabReport`, its roles (`tabHas Role`), and every DocType's rows.

`scripts/purchase/layout-from-backup.py` builds a DocType's form layout from these tables, the same way Frappe 14 built
the meta it served. It reproduces the captured layouts of 21-11-2026 (Supplier, Address, Contact, Purchase Order, the
templates, Price List) field for field.

**The old site's code.** ERPNext v14.92.14, the version the site ran (sparse clone of the tag). Read from it:
* each DocType's form script (the buttons and menus it adds), its list script and its dashboard (Connections);
* each report's filters, columns and query.

**The reports, against the old site's answers.** The whole backup was loaded into a local database by the module's own
importer (`migrate/build.ts` + `load.ts`: 3,257 POs, 5,642 receipts, 4,145 requests, 26,132 ledger rows). Each
report then ran there as its page runs it. Each was compared with the old report's own query, run on the backup's
ERPNext tables (`tests/purchase/buying-reports-db.test.ts`, local only, 9 cases, all passing).

**The live site's served scripts.** The integrator's capture of 30-11-2026, 17:12 IST, from the signed-in site
(`~/Desktop/erpnext-backup-2026-11-30/reference/live-site-2026-11-30/forms/<DocType>.js`: `__js`, `__list_js`,
`__custom_js`, `__dashboard`) was read for Purchase Order, Supplier, Supplier Group, Address, Contact, Buying Settings
and the templates:
* the `pacific_group` add-on scripts only the PO (its `purchase_order.js`: Cost Overheads, `item_tax`,
  `get_account_head`, `services_charges`), which docs/04 already replicated; every other Buying form's `__custom_js`
  is empty;
* the buttons they serve are ERPNext's, as above, plus India Compliance's on Address ("Update Address", GSTIN:
  lane 2) and Frappe's on Contact ("Invite as User", "Call") and on Address and Contact ("Links ▾", §6).

**No screen was opened in a browser.** This lane ran no dev server (the lane rules). The new pages, the workspace, the
dashboard and its charts, the Get Items dialog and the master prints are checked by their tests, the type check and the
database tests only.

**The ERP side.** The module's code on main `fad875b3`. Each form's fields were compared with the old visible fields by
script.

State: **present** (in the ERP before this lane) · **built** (this lane) · **not built** (with why) ·
**owner decision** (with what it would take) · **lane n** (another lane's).

## 1. The Buying workspace

The old Buying workspace page (`/app/buying`) had:
* six shortcuts, three with live counts: Item (enabled), Material Request (Pending), Purchase Order (To Receive / To
  Receive and Bill), then Purchase Analytics, Purchase Order Analysis and Dashboard;
* the chart Purchase Order Trends;
* eight cards of 39 links.

| Card › link | ERP |
|---|---|
| The workspace page: shortcuts and counts, chart, cards | **built**: `/purchase/buying` (sidebar "Reports & Dashboard"). Each link opens here where this login may open it; one with nothing here is greyed, with why on hover (`lib/purchase/buying/catalog.ts`) |
| Dashboard (shortcut) | **built**: `/purchase/buying/dashboard` (§1.1) |
| Buying › Material Request | lane 5 (screen present; on the card for logins with Stock) |
| Buying › Purchase Order | present (§2) |
| Buying › Purchase Invoice | **owner decision** (§3) |
| Buying › Request for Quotation, Supplier Quotation | **owner decision** (§4) |
| Items & Pricing › Item, Item Price, Price List, Product Bundle, Item Group, Pricing Rule | lane 4 (on the card) |
| Items & Pricing › Promotional Scheme | lane 4: none ever made |
| Settings › Buying Settings | **built** (§5) |
| Settings › Purchase Taxes and Charges Template, Terms and Conditions Template | present; Print **built** (§10) |
| Supplier › Supplier | present; lane 2 for creation and GSTIN; gaps in §6 for the integrator |
| Supplier › Supplier Group | **built** (§6) |
| Supplier › Contact, Address | present; Print and Contact's four missing fields **built** (§6) |
| Supplier Scorecard › Scorecard, Variable, Criteria, Standing | **owner decision** (§7) |
| Key Reports (6) | **built**, all six (§8) |
| Other Reports (9) | **built** five; four **not built** (§8) |
| Regional › Import Supplier Invoice | **not built** (§9) |

**The sidebar.** Buying stays as its rows, as Nikhil's design of 25-11-2026 has it (and `tests/purchaseAccess` holds).
It gains three rows: Supplier Group, Buying Settings, and Reports & Dashboard (the workspace page with every report).

### 1.1 The Buying dashboard (`/purchase/buying/dashboard`)

Each card and chart is as the backup defines it (`lib/purchase/buying/workspace-data.ts`):

| Old | Definition | ERP |
|---|---|---|
| Active Suppliers | count of suppliers not disabled | **built** |
| Purchase Orders to Bill | submitted POs To Receive and Bill / To Bill, the default company | **built** |
| Purchase Orders to Receive | submitted POs To Receive and Bill / To Receive | **built** |
| Annual Purchase | sum of Net Total (company currency): submitted POs this calendar year, not Draft, Cancelled or Closed | **built** |
| Purchase Order Trends (line) | the report: Monthly, based on Item, this fiscal year | **built** |
| Material Request Analysis (donut) | submitted Purchase requests of last quarter by status (Draft, Cancelled, Stopped out) | **built** |
| Purchase Order Analysis (donut) | the report's Amount to Bill / Billed Amount, its default filters (last month) | **built** |
| Top Suppliers (bars) | Purchase Receipt Trends, Monthly, based on Supplier: the ten largest | **built** |

All of them were checked against the old definitions on the backup (the db test).

## 2. Purchase Order

The list, the form, the workflow, Update Items, the twelve prints, the timeline, email and the sidebar were already
here (docs 05–08 and 15). Compared now against `purchase_order.js`, `purchase_order_list.js` and
`purchase_order_dashboard.py`.

| Old | ERP |
|---|---|
| List: indicators (Closed, On Hold, Delivered, To Receive and Bill, To Receive, To Bill, Completed) | present |
| List ⋯: Refresh, Close, Reopen, Export, Toggle Sidebar | present |
| List ⋯: Import, User Permissions, Role Permissions Manager, Customize, List Settings | **not built**: Frappe's own admin tools. Roles are set in the ERP's Users & Roles, and list columns are fixed to the old list view |
| List Actions: Approve, Reject, Purchase Receipt, Export, Assign To, Apply Assignment Rule, Add Tags, Print, Delete | present |
| List Actions: Purchase Invoice, Advance Payment | **owner decision** (accounting, §3) |
| Report view | not built: the owner's decision of 17-11-2026 (docs/05 §4) |
| Form: Approve / Reject (workflow Created → Approved / Rejected, role Admin) | present |
| Form: Update Items; Status › Hold / Resume, Close, Re-open | present |
| Form: Status › Delivered (drop-ship POs) | **not built**: no PO row was ever "Delivered By Supplier" on the old site, so the button never showed there |
| Form: Create › Purchase Receipt | present |
| Form: Create › Purchase Invoice, Payment, Payment Request | **owner decision** (§3) |
| Form: Create › Subscription | **not built**: Auto Repeat was never used (0 POs) |
| Form: Create › Subcontracting Order, Transfer › Material to Supplier | **not built**: no subcontracted PO ever (0) |
| Form: Create › Inter Company Sales Order | **not built**: no internal supplier ever (0) |
| Form: **Get Items From › Material Request** (MultiSelectDialog with "Select Items") | **built**: `GetItemsDialog.tsx`. It lists the PO company's submitted Purchase requests that are not Stopped and are below 100 % ordered. Ticking requests (or, with Select Items, their rows) maps them as Create › Purchase Order does (one mapper, `requestRowsForOrder`). The new PO's empty first row is dropped |
| Form: Get Items From › Supplier Quotation | **not built**: no Supplier Quotation was ever made (§4) |
| Form: Tools › Update Rate as per Last Purchase | present |
| Form: **Tools › Link to Material Request** | **built** (`link-material-request.ts`). The old messages are kept ("Assigning … to … (row n)", "Splitting n units of …"). The old script read only the first item's list of requests (`r.message[0]`), so it linked one item's rows. Here every item's rows are matched with that item's requests |
| Form: ⋯ Print, Email, Jump to field, Links, Duplicate, Copy to Clipboard, Reload, Delete, New; ‹ › | present |
| Form: Connections (Purchase Receipt, Purchase Invoice, Payment Entry, Journal Entry, Payment Request, Material Request, Supplier Quotation, Project, Auto Repeat) | present (the groups; counts where documents exist here) |
| Fields left out: Order Confirmation No / Date, Incoterm / Named Place, Shipping Rule, Project, Auto Repeat / From / To, Is Subcontracted / Supplier Warehouse, Set From / Reserve Warehouse; row Supplier Part No, Manufacturer, BOM, Blanket Order, Sales Order, Supplier Quotation | not built: 0 of 3,257 POs used any of them (counted on the backup; docs/06 §5). Their stored values are kept |
| Scan Barcode (un-hidden by a property setter) | **not built**: no item has a barcode on the old site (`tabItem Barcode` was never created), so a scan finds nothing |

## 3. Purchase Invoice — owner decision

**On the old site:** one invoice was ever made, PINV/25-26/MM-00001 of 19-04-2025, and it is **cancelled**. Purchase
Invoice Trends and the PO's Create › Purchase Invoice and Payment depended on it.

**Here:** nothing is entered. Every report that reads invoices reads nothing, as the old site did once that invoice was
cancelled:
* Purchase Order Analysis shows Billed Qty 0; Billed Amount is each PO line's stored billed amount;
* Procurement Tracker's Actual Cost falls back to the PO amount, as the old report did.

**What it would take.** The Purchase Invoice DocType posts the accounting ledger (GL entries, payable account, ITC
fields, TDS) and, with Update Stock, the stock ledger. It would need:
* the Accounts module's ledger;
* the payment flow: Payment Entry, Advance Payment, Payment Request;
* the PO's billed amounts (`billed_amt`, `per_billed`) kept up by it.

That is the Finance module's work, not this module's. The owner decides whether bills are entered here, in the ERP's
Accounts module (`accounts_*`), or in Tally as now.

## 4. Request for Quotation and Supplier Quotation — owner decision

**On the old site:** one Request for Quotation, PUR-RFQ-2025-00001, a draft (never submitted). Supplier Quotation: none
(its table was never created).

**What building them would take.** Both DocTypes can be drawn from their definitions with the generic screens
(`lib/purchase/doc`: list, form, submit, cancel, amend, Standard print). The layouts come from
`layout-from-backup.py`. Beyond that:
* the Supplier Quotation's totals and taxes, from the PO's calculation engine (`calc/`);
* the RFQ's supplier e-mails and portal link (the "Send Supplier Emails" button and its Notification);
* the mappers RFQ → Supplier Quotation → PO (Get Items From › Supplier Quotation);
* Supplier Quotation Comparison.

They are not half-built here: with no record ever made, the owner should say whether the team will quote through the
ERP.

## 5. Buying Settings — built (read only)

`/purchase/buying-settings` (sidebar Buying › Buying Settings) shows the old site's saved values in the old form (three
tabs). They were last saved 23-03-2024 by Administrator. Each setting is listed with where this ERP follows it
(`lib/purchase/buying-settings.ts`, held to the backup by its test):
* Supplier Naming by Supplier Name;
* Default Buying Price List: Standard Buying;
* Maintain Same Rate, with action Stop (`stock/receipt-save.ts` refuses another rate on a receipt from a PO);
* PO Required No, PR Required No;
* Allow Item To Be Added Multiple Times;
* Last Purchase Rate kept up on approval.

The others concern invoices, subcontracting, projects or the portal, none held here.

**Not built: editing them.** Each setting is a constant in the code that reads it (`orders/settings.ts`, the receipt's
save). An editable screen would need the values stored (one row, generic store) and every reader changed to read them.
It is for the owner to ask if the settings should change.

## 6. Supplier, Supplier Group, Contact, Address

| Item | ERP |
|---|---|
| **Supplier Group** (15 groups; a supplier's required link) | **built**: `/purchase/supplier-groups`, list and form as the old ones, behind the buyers' gate, written by the masters' tiers. supplier_group.py / .js rules: the root is read only ("This is a root supplier group and cannot be edited."); the parent defaults to All Supplier Groups, must be a group and not the group itself, and no loops; a group with children stays a group; Delete is refused for the root, for a group with children, and for a group a supplier names. Needs **scripts/0178** (§12). The Tree view is not built (the list is; Item Group's tree component is lane 4's file) |
| Supplier Group: Default Payment Terms Template, Default Payable Accounts | on the form; held in the group's old row; nothing reads them (as `docs/09`: groups carry no defaults here) |
| **Contact**: Address, Is Billing Contact, More Information (Department, Unsubscribed) | **built** (none of the 378 contacts used them) |
| Contact: Google Contacts section | not built: Frappe's Google integration was never set up |
| Address, Contact: **Links ▾** (one entry per linked party, opening it) | **built** (`PartyLinksMenu.tsx`): a supplier opens its page; a customer or company has none here, so it is listed, not linked |
| Contact: Invite as User | not built: ERP logins are made in Users & Roles, not from a contact |
| Contact: Call | not built: shown only with a telephony integration, never set up |
| Address: Update Address (India Compliance, from the GSTIN) | lane 2 (GSTIN) |
| Supplier: View › Accounting Ledger, Accounts Payable; Create › Bank Account, Pricing Rule; Actions › Get Supplier Group Details, Link with Customer | lane 2's form; accounting and selling are not held here (docs/09) |
| **Address**, **Contact**: ⋯ › Print (Standard) | **built** (§10) |
| Address: every visible field | present (0 missing, by script) |
| Supplier (lane 2's files) | 12 old visible fields are not on the form. 0 suppliers used 11 of them: Print Language, Website, Supplier Details, Is Internal Supplier / Represents Company / Allowed To Transact With, Default Company Bank Account, GST Transporter ID, Reverse Charge Applicable, and the two "Allow Purchase Invoice Creation Without …" checks. The **Accounting tab** (Party Accounts) held **120 rows** on the old site: for the integrator / lane 2. Also Supplier's ⋯ Print (Standard, and the IRS 1099 Form, a US tax form) and the dashboard's billing figures. The generic print now finds the Supplier screen (`printScreenBySegment`), so it needs only `app/purchase/suppliers/[id]/print/page.tsx` and "suppliers" in `PRINTABLE_MASTERS` |
| Supplier Addresses And Contacts (report) | **built** (§8) |

## 7. Supplier Scorecard — owner decision

**On the old site:**
* no Supplier Scorecard and no Criteria (their tables were never created);
* Variable: ERPNext's 20 standard rows; Standing: its 4 standard rows. Both are installed with ERPNext; nobody made
  one.

**What building them would take.** The four forms can be drawn by the generic screens. A scorecard's purpose is its
periodic scoring: `supplier_scorecard.py` makes a Scorecard Period per supplier and period, and each variable's figure
comes from a Python function over POs, receipts and invoices (`supplier_scorecard_variable.py`, about 20 functions:
on-time shipments, rejected quantity, invoiced amounts…). The criteria formulas combine them, and the standing that
results can hold POs or warn.

Building the forms without the scoring would be a half-build. The owner decides whether suppliers are to be scored.

## 8. Reports

Each report is ERPNext 14.92's own, ported (`lib/purchase/buying/reports.ts`, pure; `report-data.ts`, the old query
over this module's tables). Each page has the old filters (address-bar driven), columns, chart and total row, plus the
existing report menu (Refresh, Print, PDF, Export). The gate follows the old report's roles: Purchase User → the buyers'
"view", Stock User alone → "stock".

| Report | ERP | Checked against the old query (db test) |
|---|---|---|
| Purchase Analytics | **built** `/purchase/purchase-analytics`: tree Supplier / Supplier Group / Item Group / Item; based on Purchase Order or Receipt; Value or Quantity; Weekly / Monthly / Quarterly / Yearly; group trees indented, no total row | FY 2025-26 by supplier: every supplier's total; the Supplier Group tree's root = the sum |
| Purchase Order Analysis | **built**: group by PO, the Amount to Bill / Billed donut. Status is one choice here (it was a multi-select) | every line of FY 2025-26 (over 1,000): qty, received, amount, billed amount, received amount, pending |
| Supplier-Wise Sales Analytics | **built** (gate Stock: its roles were Stock User, Accounts Manager). The old report joined a Python set of suppliers (its order changed from run to run); here they are in name order | November 2025: every item's consumed + delivered qty |
| Items to Order and Receive (Requested Items to Order and Receive) | **built**: group by request, the stacked chart of the first 30 items | FY 2024-26: every request × item's Qty to Order and to Receive |
| Purchase Order Trends | **built**: Period, Based On (Item, Item Group, Supplier, Supplier Group, Project), Group By, Fiscal Year; group-by rows as the old ones (based-on cells blank); the line chart | FY 2025-26 monthly by item: every row's totals; the months add up |
| Procurement Tracker | **built**: request rows never ordered, then each PO row with its request and receipt date. The old receipt date was whichever receipt the database gave last; here the latest | FY 2025-26: unordered request rows; PO × request-row groups |
| Items To Be Requested | **built** (the old query report: Bins with projected qty below 0, lowest first) | the same count and order |
| Item-wise Purchase History | **built**. A query report had no filter bar; here Item, Supplier and dates narrow it | FY 2025-26: the same count |
| Purchase Receipt Trends | **built** (the Top Suppliers bars) | FY 2025-26 monthly by supplier: every row's totals |
| Material Requests for which Supplier Quotations are not created | **built**. No quotation was ever made, so it lists every submitted Purchase request row not Stopped, as the old one did | the same count |
| Supplier Addresses And Contacts (Address And Contacts, party Supplier) | **built**: each supplier's addresses and contacts side by side. Customer and Sales Partner are not held here | the same row count |
| Purchase Invoice Trends | **not built**: no invoice is held (§3); it would be Purchase Receipt Trends' engine over invoices |
| Subcontracted Raw Materials To Be Transferred, Subcontracted Item To Be Received | **not built**: subcontracting is not held; no subcontracted PO was ever made |
| Supplier Quotation Comparison | **not built**: no Supplier Quotation (§4) |

## 9. Import Supplier Invoice — not built

ERPNext's Regional DocType for **Italy**. It imports Italian electronic invoices (FatturaPA XML in a zip) as Purchase
Invoices. Its table was never created on the old site, and it does not apply to an Indian company.

## 10. The settings templates

| Item | ERP |
|---|---|
| Purchase Taxes and Charges Template, Payment Terms Template, Terms and Conditions: list, form, Rename, Delete | present |
| Payment Term: list, form, Rename, Delete | present |
| Payment Term: Mode of Payment, Discount Settings (Discount Type, Discount, Validity Based On, Validity) | **built**, in the old two columns; Mode of Payment offers the old site's five modes. A template's row takes them from its term. 0 of 207 terms used them |
| ⋯ › Print (Frappe's Standard, the only format these had) on Address, Contact and the four templates | **built**. The generic print view and its API now find the Buying masters (`printScreenBySegment`). A master's own rows are read for the print (`print/master-children.ts`: a contact's emails, numbers and links, a template's taxes or terms, an address's links). Checked on the backup against the old rows (the db test). The rendering itself could not run here: this checkout's `node_modules` lacks nunjucks |
| Purchase Taxes and Charges: rows' Cost Center, Account Currency, the after-discount and company-currency amounts, Considered In Paid Amount, Service Price | not on the template's grid: computed or accounting fields, never set on a template (docs/09) |

## 11. What is left, and why

**Owner decisions:**
1. **Purchase Invoice** (§3), and with it: Purchase Invoice Trends; the PO's Create › Purchase Invoice, Payment and
   Payment Request; the list's Actions › Purchase Invoice and Advance Payment. Accounting, not this module.
2. **Request for Quotation / Supplier Quotation** (§4): one draft RFQ and no quotation in 2.5 years.
3. **Supplier Scorecard** (§7): never used; needs its scoring engine.
4. **Editable Buying Settings** (§5).

**Not built, never used on the old site (0 records):**
* subcontracting (two reports, the PO's subcontract buttons);
* Auto Repeat (Create › Subscription);
* inter-company orders;
* drop-ship "Delivered";
* Scan Barcode (no barcodes);
* the PO fields in §2;
* Supplier Group's Tree view;
* Contact's Google Contacts;
* Import Supplier Invoice (Italian).

**Not built, Frappe's own tools:** List ⋯ Import, User Permissions, Role Permissions Manager, Customize, List Settings.

**Not checked:** the new screens in a browser.

## 12. For the integrator

**Commits:** `0170baff`, `9f8d9cdb`, `f059faae`, `9a36ff6c`, `b73f4279`, `961962c8`, `8b1bb7be`, `e87e3a8f`,
`c17a42d4`, `bec3eb4f`, `f169f43e`, `e592977c`, `0ebbe47f` (and the commit holding this revision).

**Checks run here:** `npm run test:purchase` 32 files / 429 tests passed (the 4 database files skipped without their
local URLs; `buying-reports-db` passes 9 / 9 against the loaded backup). `npm test`: every failure is a package this
checkout's `node_modules` lacks (aws4fetch, date-fns, @tesseract.js-data); the three this lane caused (the recorded
sidebar, the print pages' sign-in check, LF reads) were fixed. `tsc --noEmit`: only TS2307 (missing packages) and
CTS's pre-existing TS7006.

**scripts/0178-purchase-supplier-group-form.sql (NOT RUN).** It adds `purchase_supplier_groups.legacy` and fills it:
* the old site's 15 groups get their own rows, written into the script from the backup of 30-11-2026;
* any other group gets a row from its columns.

It is idempotent and logged once. Rehearsed twice on a hand-made table (one log row; 15 + 1 rows filled), then twice on
the module's real table holding the backup's 15 groups (one log row, 15 filled; `prisma migrate diff` then shows
nothing for the table). Run it on Neon
**before** the code: the Supplier Group screen and the link check read the column. The Prisma model
`PurchaseSupplierGroup.legacy` and `tests/purchase/supplier-group.test.ts` hold it. The importer (`migrate/build.ts`)
fills the same column. 0179 is unused.

**Shared files edited:**
* `routes.ts` (paths, and three Buying rows appended to `PURCHASE_NAV`);
* `doc/screens.ts` (the Supplier Group screen, `printScreenBySegment`);
* `doc/doc-save.ts` (Supplier Group's write, rules and delete refusals);
* `doc/master-form.ts`, `doc/links.ts`, `doc/layouts/index.ts` (one spread of `layouts/buying.ts`);
* `like-rules.ts`;
* `app/api/purchase/lookup/route.ts` (`parentSupplierGroup`);
* `DocPages.tsx`, `DocEditor.tsx`, `app/purchase/doc-actions.ts` (a screen's own gate);
* `app/api/purchase/attachments/[id]/route.ts`, `api/purchase/doc-print`, `[doctype]/[id]/print` (the master prints);
* `print/doc-print.ts`;
* `OrderForm.tsx` (Get Items From and the Tools item);
* `orders/form-load.ts` (`requestRowsForOrder`);
* `MasterScreen.tsx` (⋯ Print);
* `masters/contact/*`, `masters/templates/*`;
* `navModel.ts` (three icons);
* `migrate/build.ts`;
* tests: `nav.test.ts`, `lookup-access.test.ts`, `tests/purchaseAccess.test.ts` (the Buying rows now 12).

**The generic gate change.** The generic record and new pages, their server actions, and a non-PO attachment's
download now ask a screen's own `gate` / `write` (`"stock"` when unset, so the Stock screens are unchanged). Lanes 4
and 5 adding Buying-gated screens rely on it.

**Running the reports' comparison locally:**
1. Load the backup into a local database with the module's schema (the importer's `build` + `loadAll` over
   `erpnext_legacy`'s tables).
2. Run `BUYING_REPORTS_DB_URL=… ERPNEXT_BACKUP_DB_URL=…/erpnext_backup_test npx vitest run --config
   vitest.purchase.config.ts tests/purchase/buying-reports-db.test.ts`.
