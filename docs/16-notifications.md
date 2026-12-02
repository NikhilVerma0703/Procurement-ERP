# 16 — The old site's e-mail notifications

**Status:** built 30-11-2026 on branch `lane/notifications` (from main `fad875b3`). **Every rule ships OFF.**
Script `scripts/0184-purchase-notifications.sql` is written and rehearsed locally, **not run** anywhere else.

The owner's final completeness pass (30-11-2026) asked that nothing the old ERPNext site did is missing. The old
site sent e-mail on procurement events through 16 enabled **Notification** records. They are brought over here as
data, verbatim, and sent again on the same events, with the same subject, message and conditions.

## 1. What the old site had, and what it actually sent

- Source: the final backup, `erpnext_legacy."tabNotification"` and `"tabNotification Recipient"` (enabled = 1).
- Frappe's rules (frappe 14.101.1, `notification.py`, `document.py`), kept here:
  - **New** fires once, when a record is first saved (a record saved and submitted at once too).
  - **Save** fires on **every** save: the first, each later one, and the submit (on_update runs before on_submit).
  - **Submit** fires on submit. **Value Change** fires when the watched field differs from before the save
    (also when the status updater writes it).
  - The condition and each recipient row's own condition are Python, judged against `doc`.
  - Recipients by role are every enabled user with the role (never Administrator or Guest), each once.
  - The subject is rendered only when it holds `{`; the message as stored (HTML, though typed "Markdown").
  - None attached a print; none used "Send to all assignees"; all went from the system address
    (Pacific Group, tech@thepacific.group).
- What the old site sent (`tabCommunication`, Automated Message): 936 for Material Requests, 418 for receipts,
  95 for POs, 44 for Quality Inspections, 18 for Gate Entries. **The last one is dated 23-09-2024.** The site
  has sent no notification for over two years, so switching these on starts mail that staff have not had
  since then. That is the owner's decision.

## 2. The sixteen rules, their hooks and their state

| # | Rule (old name) | DocType · event | Condition | To (old roles) | Hook here | State |
|---|---|---|---|---|---|---|
| 1 | Gate Entry {{doc.name}} Is Saved | Gate Entry · New | `doc.docstatus == 0` | Store Head | `gate-entries/actions.ts` saveGateEntryAction | Can send once mapped |
| 2 | Gate Entry {{doc.name}} Is Submitted | Gate Entry · Submit | `doc.docstatus == 1` | Store Head | submitGateEntryAction | Can send once mapped |
| 3 | GRN Completed | Purchase Receipt · Submit | — | Store Head, Admin | `receipts/actions.ts` submitReceiptAction | Can send once mapped |
| 4 | Indent Done | Material Request · Submit | — | Purchase Head (if Purchase), Store Head (if not) | `doc-actions.ts` saveDocAction | Can send once mapped |
| 5 | Material Request {{doc.name}} Is Issued | Material Request · Submit | — | Store Head / Admin / Purchase Head on status Issued / "Transfered"; Materail Request Head on Material Issue | saveDocAction | Can send once mapped (at submit a request is Pending, so only the Material Issue row can hold — as on the old site) |
| 6 | Material Request {{doc.name}} Is Saved | Material Request · New | — | Request Dept Head, Materail Request Head, Store Head (Draft Material Issue); Molding Dept (Draft Material Transfer) | saveDocAction | Can send once mapped |
| 7 | Material Request Receipt Notification | Material Request · Value Change (status) | `doc.status == "Received" or doc.status == "Partially Received"` | **blank on the old site** | saveDocAction, changeDocStatusAction, and after a receipt / Stock Entry / PO submit for the requests their rows name | **Cannot send:** no recipient (never sent there either), and no receipt here updates a request's received qty yet |
| 8 | New Material Request {{doc.name}} Is Save | Material Request · New | `material_request_type == "Purchase"` | Request Dept Head | saveDocAction | Can send once mapped |
| 9 | New Material Request {{doc.name}} Is Submitted | Material Request · Submit | `material_request_type == "Purchase"` | Purchase Manager, Store Head | saveDocAction | Can send once mapped |
| 10 | Notification for new fiscal year | Fiscal Year · New | `doc.auto_created` | **blank on the old site** | none | **Cannot send:** no Fiscal Year records here (a document's year is worked out from its date); no recipient there either |
| 11 | Purchase Order {{doc.name}} Is Save | Purchase Order · New | `workflow_state == "Created"` | Request Dept Head, Store Head, Purchase Head, Admin | `orders/actions.ts` saveOrderAction (notifyOrder, as before) | Can send once mapped |
| 12 | Purchase Order {{doc.name}} Is Submit | Purchase Order · Submit | `workflow_state == "Approved"` | Admin, **Supplier**, Store Head, Purchase Head, Request Dept Head | approveOrderAction, bulkWorkflowAction (notifyOrder) | Can send once mapped. "Supplier" is a mappable role of the company's own staff, never the PO's supplier (§5) |
| 13 | Purchase order approved | Purchase Order · Submit | `workflow_state=="Approved"` | the creator (owner), the PO's contact_email | as 12 | Can send (needs no mapping) |
| 14 | Purchase Receipt {{doc.name}} is save | Purchase Receipt · New | `custom_inspection_required_before_purchase == 1` | Quality Head | saveReceiptAction; `orders/actions.ts` bulkPurchaseReceiptAction (receipts made from the PO list); `stock-tool-actions.ts` saveAmendedReceiptAction (an amendment) | **Cannot send yet:** nothing here sets a receipt's "Inspection Required before Purchase". The old site's own app set it when an item of the receipt required inspection before purchase (1,965 of its 1,967 such receipts); once a receipt save sets it, the rule fires with no other change |
| 15 | Quality Inspection {{doc.name}} is Submitted | Quality Inspection · Submit | `status == "Accepted" and docstatus == 1` | Store Head, Admin, Molding Head, R&D Head | saveDocAction (by DocType); `stock-tool-actions.ts` bulkDocAction (the list's bulk Submit) and makeQualityInspectionsAction (inspections made from a receipt: New only) | Can send once mapped. Quality Inspections are entered on the Tools card since the final audit (30-11-2026) |
| 16 | Quality Inspection Alert | Stock Entry · **Save** | `inspection_required==1` | Quality Head, Store Head | saveDocAction; bulkDocAction (bulk Edit and Submit are saves) | Can send once mapped. Note: Save means every save and the submit, as on the old site |

The texts, conditions and recipient rows are in `src/lib/purchase/notify/rules.ts`, copied verbatim, typos
included ("Materail Request Head", "Transfered"): the conditions run as written, so a corrected spelling would
change what fires.

**GRN Completed** is a Submit rule. The backup's row also names `value_changed = status`, a leftover that Frappe
reads only for a Value Change event.

## 3. How it works

- **`rules.ts`** (pure): the sixteen as data; `ruleReadiness` for the admin screen.
- **`engine.ts`** (pure):
  - the events an action causes (`eventsOf`: new → New, Save; save → Save; submit → Save, Submit; cancel →
    Cancel);
  - the rules due;
  - the record as a Frappe document (`frappeDoc`: Int and Check fields, docstatus and idx as Python ints, so
    `doc.docstatus == 0` holds for the stored text "0");
  - conditions judged by the module's Jinja (`print/jinja.ts`: Python truth and comparison);
  - subject and message rendered with `doc`, `frappe.utils.flt`, `nowdate`, `_`;
  - recipients;
  - the event key: New and Submit once per record, each Save by the record's `modified`, a Value Change by its
    value.
- **`dispatch.ts`**:
  - `notifyAfter(doctype, id, action, actor)` is **the one call** each path makes after its write answered ok.
    It schedules `notifyPurchase` with `next/server` `after()`, so mail never slows, fails or undoes the save.
  - `notifyPurchase` reads the settings first and stops there when no rule of the DocType is on (nothing else is
    read).
  - Otherwise it reads the record again as it now stands, judges, and finds the recipients.
  - **It claims the event's key** in `purchase_notification_log` (unique per rule, record and event), so a retry
    or a double click mails nothing twice.
  - It sends through `server/mail.ts` from the **ERP's own mailbox** (the old site used its system address), and
    writes the record's timeline card ("Notification sent to …"): a PO's in `purchase_order_events` through
    `outbox.ts queueAndSend`, a Stock document's in `purchase_doc_events`.
  - The log row says Sent, Not Sent (no mailbox; View-as; a test deploy) or Error.
  - It never throws.
  - A rule whose recipients come to nobody writes nothing.
- **Value Change (rule 7):**
  - judged on every call for a Material Request;
  - after a receipt's, Stock Entry's or PO's submit or cancel, judged for the requests their rows name;
  - the first look at a request only records its status (the value before is not known), so a change is
    noticed from the second look on.
- **The lists' bulk actions** (`stock-tool-actions.ts` bulkDocAction, final audit): each record done is notified as
  its own save, submit or cancel; Material Requests' and Stock Entries' rules fire there too.
- **`settings.ts`**: `purchase_settings` key `notifications` holds `{ rules: {key: true}, roles: {old role:
  [addresses]} }`. No row, or no table: every rule is off.
- **The PO's three** used to be a separate layer (`notify/notifications.ts`, switched by `PURCHASE_NOTIFICATIONS=on`,
  recipients from the old site's role holders in `purchase_users.roles`). That layer is gone: `notifyOrder` now
  calls the same dispatcher, and the env setting is no longer read.

## 4. The admin screen

- **`/purchase/notifications`** (an ERP admin only; not in the sidebar, which keeps the old site's menus):
  - each rule with its switch, when it fires, its condition, who it goes to and its state ("Can send", "Sends
    nothing until X has addresses", "Not to X", "Cannot send here — …");
  - then each old role's addresses: an ERP login picked from the list, or any address typed, one per line;
  - then the latest sendings.
- Under each role it shows who held that role on the old site (`purchase_users`), as a hint only.
- An ERP login that is switched off is never mailed.
- The save goes through `purchaseWrite()` (View-as refuses it). A bad address is refused by name.
- Files:
  - `src/app/purchase/notifications/page.tsx` and `actions.ts`;
  - `src/components/purchase/notifications/NotificationsAdmin.tsx`.

## 5. Departures from the old site

1. **No old roles here.** Store Head, Purchase Head and the rest are mapped by an admin to ERP logins or
   addresses. On the old site they were held by 7 to 12 users each, mostly the same people. With nothing mapped,
   nothing is sent.
2. **"Supplier" (rule 12) is a mappable old role, like the others. It never mails a supplier.**
   - The brief first said "the PO's contact email, else the supplier's email". The backup shows the old site
     did not do that:
     - its Supplier role was held by 12 **internal** staff (`"tabHas Role"` joined to `"tabUser"`: 12 enabled
       System Users, no Website/portal user);
     - none of the 5 "Is Submit" mails it sent (`"tabCommunication"`, Automated Message) went to the PO's
       contact email.
   - So the coordinating session decided "faithful" (30-11-2026): rule 12 mails whoever the admin maps to
     Supplier, nothing else.
   - Rule 13 keeps its old row: the creator (owner) and the PO's `contact_email`. That one did reach suppliers'
     contacts on the old site.
3. **Sender:** the ERP's own mailbox (global `SMTP_*`), for every notification, the PO's included. Before, a PO
   notification used the acting login's own mailbox when it had one.
4. **Rules 7, 10, 14** cannot send here (§2). Rule 14 waits on the receipt's save setting its inspection flag
   from its items (another lane's work); the hook is already in place.

## 6. Storage: scripts/0184 (NOT RUN)

- **`purchase_settings`**: `key` PK, `value` JSONB, `updated_by`, `updated_at`. It inserts no row, so every rule
  stays off.
- **`purchase_notification_log`**:
  - columns `id`, `rule`, `doctype`, `doc_name`, `event_key`, `value`, `status`, `recipients`, `subject`,
    `error`, `by_email`, `at`;
  - unique `(rule, doctype, doc_name, event_key)`;
  - an index on `at`.
- Additions only; one transaction; refuses on a half-made table; idempotent; one `action_log` row
  (`0184-purchase-notifications`).
- Prisma models: `PurchaseSetting` and `PurchaseNotificationLog`, the last two of the schema.
- Both tables are in `migrate/load.ts` `KEEP_ON_RELOAD`: a reload of the old site's data keeps the switches, the
  role map and what was sent. The reload guard's 85 tables are unchanged.
- Rehearsed locally on 30-11-2026:
  - two runs gave one log row;
  - the catalog matched Prisma's own DDL for the two models (md5 `521d484dc3397fd9756e38da10e21aa7` over the
    columns and indexes).
- The number 0184 was given by the brief. 0177 to 0183 may be other lanes'.

## 7. The owner's go-live steps

1. Merge, with 0184 run on Neon **before** the code (rehearsal branch, backup branch, then the Neon SQL tool, as
   for 0176).
   - Without 0184 nothing breaks: every rule reads off, and the screen says the tables are missing and cannot
     save.
2. Make sure the ERP's global mailbox is set (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in Vercel
   Production). Without it each sending is logged "Not Sent".
3. If `PURCHASE_NOTIFICATIONS=on` is set in Vercel, it no longer does anything. Remove it.
   - The PO's three rules then send only once switched on here.
4. On `/purchase/notifications`: give each old role its addresses (Supplier included: the company's own staff, §5.2), then switch
   on the rules wanted, one at a time. Watch "Latest sendings" and the records' timelines.

## 8. Tests

- `tests/purchase/notifications.test.ts`:
  - the catalogue against the backup;
  - events → rules;
  - every condition on stored shapes;
  - rendering, rule 7's table included;
  - recipients;
  - keys and Value Change;
  - the dispatcher with the db and mailer mocked: **off sends nothing and reads nothing**; no recipients writes
    nothing; one mail per event; a later save is its own; a failed mail is logged, never thrown; no mailbox →
    Not Sent; a PO goes through its own outbox.
- `tests/purchase/notifications.test.ts` "the hooks": every hooked save, submit and status path (13 of them) still
  makes its call after its sealed write; a merge that drops one fails.
- `tests/purchase/notifications-admin.test.ts`: readiness; the save (admin only, bad addresses refused, unticked
  rules saved off, View-as refused).
- `tests/purchaseSchema0184.test.ts`: models against the script; the script's shape; the reload keep list.
- Updated deliberately:
  - `tests/purchase/activity.test.ts`: the PO's three, now through the catalogue;
  - `tests/purchase/merge.test.ts`: 88 models, five scripts;
  - `tests/purchaseWriteSeam.test.ts`: `notifyAfter` follows a sealed write; the new actions file.
