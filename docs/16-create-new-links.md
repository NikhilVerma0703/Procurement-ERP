# "+ Create a new …" in the link fields, and the Purpose options

**Built 30-11-2026** on branch `lane/create-new`. **Asked by the owner (30-11-2026):** the link dropdowns had no "Create
New" option, as the old site's had, naming four that must work (Supplier, Item Code, Payment Terms Template, Terms and
Conditions); and the PO's Purpose options become General, Domestic, Imports.

## What Frappe 14.101.1 did (the source, read at tag v14.101.1)

- `form/controls/link.js`: under every link's results, unless the field is `only_select`:
  - **"Create a new {0}"** (a `+` icon, the primary colour) when `frappe.model.can_create(doctype)`;
  - the custom link options, if any (none on the old site);
  - **"Advanced Search"** (a search icon), always on a desk form.
- `new_doc()`: `route_options.name_field` = what was typed; `frappe._from_link` remembers the field. Then
  `frappe.ui.form.make_quick_entry(doctype, doc => me.set_value(doc.name))`.
- `model/create_new.js`: `name_field` goes to the DocType's autoname field (`autoname: "field:X"`), else its title
  field. From the old site's DocType table: Supplier → `supplier_name` (named by Supplier Name), Item → `item_code`,
  Payment Terms Template → `template_name`, Payment Term → `payment_term_name`, Terms and Conditions → `title`, Purchase
  Taxes and Charges Template → `title`, Item Group → `item_group_name`, Price List → `price_list_name`. Address and
  Contact have neither, so nothing typed is carried; an Address or Contact made from a party's form was linked to that
  party (`frappe.dynamic_link`).
- `form.js update_calling_link`: after the new record's first save, its name was set in the calling field and the user
  was taken back to that form.
- `form/link_selector.js` (Advanced Search): a dialog "Select {DocType}", "Beginning with" ("You can use wildcard %"),
  Search, results as the name in bold with the search fields beside it, 20 at a time with More, and on no results
  "No Results" with a "Create a new {DocType}" button for a user who may create one.
- The list's standard filters (`list/base_list.js`) and report filters set no `only_select`: their link filters showed
  both entries too. So does every link here.
- Checked against the old site's live form scripts and served meta (fetched 30-11-2026 17:12 IST,
  `~/Desktop/erpnext-backup-2026-11-30/reference/live-site-2026-11-30/forms/`): no script sets `only_select` or custom
  link options, and the served autoname / title fields are the name fields above.

## What is built

- **The option, in every link dropdown** (`LinkInput`, `src/components/purchase/form/controls.tsx`). The results scroll;
  under them, always in view (the terms lists come whole, 219 rows), "+ Create a new <DocType>" and "Advanced Search".
  The arrow keys and Enter reach both; with no match, Enter takes the highlighted first entry, as Frappe's list did
  (autoFirst). No call site changed: the option follows the field's lookup type.
- **Who sees it**: the lookup route (`GET /api/purchase/lookup`) answers `create: true` only when the signed-in user
  passes the create page's own gate (`mayCreateFromLink` → `purchaseCan`): the Buying masters ask "masters" (PURCHASE,
  STORE, ADMIN, PROCUREMENT), the Stock screens drawn from their definitions ask "stock" (STORE, ADMIN, PROCUREMENT). So a
  buyer is offered "Create a new Supplier" but not "Create a new Item Group". An Address or Contact field offers it only
  once its party (supplier, company, customer) is chosen.
- **The map** (`src/lib/purchase/link-create.ts`, `LINK_CREATE`): lookup type → DocType, create page, gate, name field,
  party, and the values the field's own filter asks of a record (so the new record can be selected where it was asked
  for): a buying Price List for the PO's Price List, a group for an Item Group's parent, a service item for a service
  row, an item not kept in stock for a bundle, the form's company for a tax template.
- **The hand-back.** The option opens the create page in a NEW TAB, so the form in progress is never lost. Its address
  carries `link_token=<random>` and the typed text under the name field (as `frappe.new_doc` did). After the FIRST save
  of a record opened with a token, `MasterForm` (every Buying master, the Supplier included, whichever page lane 2 builds
  on it) and `DocEditor` (Item Group, Price List) post `{ token, doctype, value }` on `BroadcastChannel
  ("purchase-link-created")`, with a `localStorage` event as the fallback. `value` is what the lookup returns as `value`,
  the record's code: `DocEditor`'s save answers it; a master's save answers its id, and `linkCreatedValueAction`
  (`src/app/purchase/link-create-actions.ts`, read only) reads the code by that id, so no save function changed. The
  waiting `LinkInput` asks its own search for the value (the same filters) and, when listed, applies it through its
  normal pick, so the form's triggers and fetches run (a supplier's address, contact and currency; an item's details).
  It answers with an ack. The new tab then shows "<value> created and selected in the form you came from" (or that the
  field does not list it, or that the form is no longer open) with "Close this tab" and a link to the record. A browser
  that refuses to close a tab the user opened gets a line saying so.
- **The create pages take the typed text**: Item (`item_code`, and `service_item` / `is_stock_item` for the filters),
  Payment Terms Template, Payment Term, Terms and Conditions, Purchase Taxes and Charges Template (`title`, `company`),
  each through `routeOptions` (only the fields named, 140 characters). Address and Contact take the party
  (`link_doctype`, `link_name`, as before). Item Group and Price List take their fields through `DocNewPage`'s route
  options as before (unknown keys, the token among them, are ignored by `newDoc`). The Supplier page (lane 2's) takes
  `supplier_name`.
- **Advanced Search** (`src/components/purchase/form/LinkSelector.tsx`), as Frappe's: the dialog, the field's own
  filters, 20 at a time with More (the lookup answers up to its own limit, 60 for most, with `all=1`), "No Results" with
  "Create a new …" when allowed. Choosing a name sets the field as a pick does.

### Every link type

| Lookup type | DocType | "+ Create a new …" | Why not |
|---|---|---|---|
| supplier | Supplier | ✓ `/purchase/suppliers/new` (masters) | |
| item, stdItem | Item | ✓ `/purchase/items/new` (masters) | |
| serviceItem | Item | ✓ (made a service item) | |
| bundleItem | Item | ✓ (made not a stock item) | |
| alternativeItem | Item | ✓ | the list wants "Allow Alternative Item", a field the Item form here does not show: a new item is refused by the check and the field says so |
| paymentTermsTemplate | Payment Terms Template | ✓ (masters) | |
| paymentTerm | Payment Term | ✓ (masters) | |
| termsTemplate | Terms and Conditions | ✓ (masters) | |
| taxTemplate | Purchase Taxes and Charges Template | ✓ (masters; the form's company) | |
| supplierAddress, companyAddress | Address | ✓ (masters; linked to the supplier / company) | offered once the party is chosen |
| supplierContact, customerContact | Contact | ✓ (masters; linked to the supplier / customer) | offered once the party is chosen |
| itemGroup, parentItemGroup | Item Group | ✓ `/purchase/item-groups/new` (stock; a parent made a group) | |
| priceList, anyPriceList | Price List | ✓ `/purchase/price-lists/new` (stock; buying, or the rule's buying / selling / currency) | |
| purchaseOrder, gateEntryOrder | Purchase Order | — | the field lists submitted POs only; a new PO is a draft until it is approved, so it could never be taken |
| gateEntry | Gate Entry | — | the field lists submitted gate entries only (same reason) |
| supplierGroup | Supplier Group | — | no Supplier Group page in this ERP |
| company | Company | — | no Company page (the companies came from the old site) |
| warehouse | Warehouse | — | no Warehouse page |
| costCenter | Cost Center | — | no Cost Center page |
| account, expenseAccount, taxAccount | Account | — | no Account page (the chart of accounts is not kept here) |
| currency | Currency | — | no Currency page |
| uom | UOM | — | no UOM page |
| itemTaxTemplate | Item Tax Template | — | no Item Tax Template page |
| taxCategory | Tax Category | — | no Tax Category page |
| letterHead | Letter Head | — | no Letter Head page |
| customer | Customer | — | no Customer page in the Procurement ERP |
| hsnCode | GST HSN Code | — | India Compliance's list; no page |
| itemAttribute, itemAttributeValue | Item Attribute (Value) | — | no Item Attribute page |
| user | User | — | logins are made in the ERP's Users & Roles |
| taxWithholdingCategory | Tax Withholding Category | — | no table (the values in use) |
| batch | Batch | — | no Batch page |
| stockEntryType | Stock Entry Type | — | no Stock Entry Type page |
| fiscalYear | Fiscal Year | — | the years are worked out from the date |
| country | Country | — | a fixed list |

Advanced Search is in every link dropdown.

### Where it differs from the old site

- The create page opens in a new tab, not the quick entry dialog or the same tab (the owner's brief: never lose the
  form in progress).
- The value is taken only when the field's own search lists it (the field keeps only what its list offers, here as on
  the old site's links after validation); otherwise the field says so and stays as it was. A search of 20 names or more
  may have been cut by the lookup's limit, so there the absence proves nothing and the new record is taken.
- Enter reaches "Create a new …" and "Advanced Search" only once the list on screen is the current text's, so a fast
  Enter (or a scanner) never opens a tab or the dialog while the search is on its way.
- The words are Frappe's: "Create a new Terms and Conditions" (the owner's message wrote "Create New Terms and
  Conditions"; Frappe 14 has one form for every DocType).
- Advanced Search finds the text anywhere in the name ("%" is accepted and ignored), as the dropdown does; Frappe's
  started with it unless a % was typed.
- A field inside a row editor or dialog that is closed before the new record is saved cannot take it; the new tab then
  says the form is no longer open.

## Purpose (`purpose_of_purchase`; old custom field `custom_purpose_of_purchase`)

- Options **General, Domestic, Imports** (were General / Domestic / Exports): `PURPOSES` in
  `src/lib/purchase/orders/options.ts` (the form, the list filter, the save's validation) and the captured layout
  `src/lib/purchase/doc/layouts/purchase-order.json`. The prints print the stored value. The importer
  (`migrate/build.ts`) keeps an old value that is no longer an option, noting it, as before.
- The one PO that said "Exports", **PUR-ORD/25-26/00663** (submitted, To Bill; on the old site's backup of 30-11-2026:
  Exports 1, Domestic 6, General 1,923, blank 1,327), is changed to "Imports" by
  **`scripts/owner-2026-11-30-po-purpose-imports.sql` — NOT RUN.** Keyed on the value (every PO still saying
  "Exports"), not the number. One transaction: the column and `updated_at`, a
  Version on the PO's timeline ("Purpose: Exports → Imports", shown as by Administrator), one `action_log` row
  (`owner-2026-11-30-po-purpose-imports`); idempotent (a second run changes and logs nothing; tried twice on a local
  scratch database). Run it with the deploy: until then that PO shows "Exports" and a Duplicate of it asks for a Purpose
  again. **Run it again after any top-up** from the old site's export (`npm run purchase:topup:xlsx` updates existing POs
  from the export, which still says "Exports"). The prints print the stored value; none tests for "Exports".

## Tests

`tests/purchase/link-create.test.ts` (vitest, `npm run test:purchase`): the map (every page exists and gates on the action
named; the owner's four labels; the types left out), the route's `create` per tier, the create address (token, name field,
party, filter values), route options, tokens, the message checks, the hand-off through Node's BroadcastChannel and a stub
storage (taken, refused, nobody; one delivery when both carry it), the source seams in `LinkInput`, `MasterForm`,
`DocEditor`, and Purpose (options, filter, layout, the save's validation, the script's shape).

**Not checked in a browser** (no dev server in this lane). For the integrator, the click-through: on a new PO, type in
Supplier, Item Code (a row), Payment Terms Template and Terms (Terms tab) and choose "+ Create a new …" in each; save the
new record in the tab that opens; the record must be selected in the PO (the supplier's address and contact filled, the
row's item details fetched) and the tab must read "… created and selected in the form you came from"; "Close this tab".
Also Advanced Search on one field, and a PURCHASE login not offered "Create a new Item Group" on an Item's Item Group.
