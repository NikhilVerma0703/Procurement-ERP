# 17 · PO Tracking Register in Google Sheets

**Owner decision, 18-12-2026.** The Procurement Manager no longer copies PO details into Excel. The ERP keeps
a Google Sheet, **PACIFIC ENGINEERED SURFACES – PURCHASE ORDER TRACKING REGISTER**, in the Drive of
`procurement@pacific-surfaces.com`. It has one row per **active** Purchase Order, the latest on top;
since 23-12-2026 it takes in only the POs made with the Procurement Manager's login (below).

- **One-way:** ERP → sheet. Nothing typed in the sheet ever changes the ERP (confirmed by the owner, 18-12-2026).
- **The old ERPNext had no such feature.** It was added at the owner's request; the scope table is otherwise unchanged.
- **Local only for now.** It is built and tested in the standalone project. Nothing is merged into the Main ERP or
  deployed until the Procurement Manager approves the sheet.
- **Changed by the owner, 22-12-2026:** active POs only; the latest PO is S. No. 1; one tab only (the first layout's
  Corrections and Guide tabs and its legend row are gone); larger text.
- **Sheet approved as it looks, 22-12-2026** (one tab, 2,648 active POs, latest first). This approves the sheet only:
  merging into the Main ERP and deploying still need the owner's own go-ahead.

## Which POs, and in what order (`numbers.ts`)

- **Active** = not cancelled, and numbered in the running series (2025-26, which 2026-27 carries on). The 654 POs
  numbered PUR-ORD/24-25/… are a closed series of their own and are left out. Drafts are in: the owner's own
  example, PUR-ORD/26-27/02662, was one.
- **Checked on the live ERP, 22-12-2026:** 3,333 POs, of which **2,648** are active (2,280 Approved, 365 Created,
  3 Rejected). The owner's figure of 2,662 is the latest PO's *number*, not a count: 14 numbers in the series do not
  exist, 01514 exists only as a cancelled PO, and 02568 exists in both years (2,662 − 14 − 1 + 1 = 2,648).
- **Order:** PO number, latest first. S. No. follows it, so a new PO is 1 and every other number moves up by one.

## Whose POs (owner, 23-12-2026)

Two logins raise POs in Buying: the Procurement Manager's (`procurement@pacific-surfaces.com`) and the one that runs the
whole Procurement ERP, Buying and Stock. The sheet is the Procurement Manager's, so:

- **From 23-12-2026 17:08 IST on, a new PO comes in only if it was made with the Procurement Manager's login.** Another
  login's new PO never gets a row, not even when the Procurement Manager approves it.
- **By the account, not by a name.** `createdBy` is the email of the signed-in login. The server stamps it when the PO is
  first saved (`orders/save.ts`); the form cannot send or change it. The rule is `isRegisterPo()` in `numbers.ts`.
- **Every PO in the sheet by then stays,** whoever made it: 2,667 on the live ERP, the latest 02681. Those rows go on
  following the ERP (an old PO approved today says Approved). When such a PO is cancelled or deleted, its row stays too: it
  loses its S. No. and says Cancelled or Not in ERP.
- **An amended PO is a new PO,** made by whoever amended it.
- **If that login's email is ever changed,** change `REGISTER_LOGIN` in `numbers.ts` with it.

## The sheet

### Tab **PO Register**

- **Row 1:** the title.
- **Row 2:** the status line ("Last synced from the Procurement ERP: …", or "⚠ Sync failed at …" when a sync failed).
- **Row 3:** the headings, frozen.
- **From row 4:** one PO per row, the latest PO number on top.
- **Formatting:**
  - a filter on the headings;
  - borders throughout; alternate rows lightly striped;
  - dates as dd-mm-yyyy;
  - amounts as ₹ with Indian grouping (₹12,34,567.00);
  - text sizes: title 22, headings and cells 13, status line 12;
  - spreadsheet locale en_GB (Google's API refuses en_IN; dates typed day first are read right), time zone
    Asia/Kolkata.

| # | Column | Filled by | Source |
|---|---|---|---|
| 1 | Sl. No. | sync | The latest PO number is 1. Renumbered when a PO is added or leaves. |
| 2 | Date | ERP | Details › Date (`transaction_date`) |
| 3 | PO Number | ERP | The PO's number (`number`) |
| 4 | Supplier Name | ERP | Details › Supplier, its name (`supplier_name`) |
| 5 | Total Amount (INR) | ERP | Totals › Grand Total × exchange rate (`grand_total` × `conversion_rate`). Not the stored `base_grand_total`: it leaves out the Cost Overheads that the old add-on put into the Grand Total (11 active POs). |
| 6 | Payment Terms | ERP | Terms › Payment Terms Template. When it is empty: the Payment Term of each Payment Schedule row, joined with " + ". |
| 7 | Delivery Terms | ERP | Terms › Terms & Conditions › **Terms**, e.g. Immediate (`terms_template_id`). This is the line the PO sheet prints as DELIVERY TERM. When it is empty: the first line of the Terms and Conditions text that mentions delivery ("DELIVERY AT PACIFIC"), with any "Delivery Term –" label removed. Otherwise blank. |
| 8 | Payment Status | **manager** | Blank when the row is added; never written by the sync. It has a dropdown (Not Paid / Advance Paid / Partially Paid / Fully Paid), and any other text is still accepted. |
| 9 | Pending Amount (INR) | **manager** | Blank when the row is added; never written by the sync. |
| 10 | Delivery Status | ERP | Workflow state: **Created → Pending** (amber), **Approved → Approved** (green). Also Rejected (red). Cancelled, Not in ERP and Duplicate row (grey) appear only on a row kept for what was typed in it (below). |
| 11 | PO Status | ERP | The PO's status: Draft, To Receive and Bill, To Bill, Completed, On Hold, Closed, Cancelled. It shows whether the goods have come in. |
| 12 | Supplier GSTIN | ERP | Address & Contact › Supplier GSTIN |
| 13 | Expected Delivery Date | ERP | Details › Required By (`schedule_date`) |
| 14 | ERP Ref (hidden) | sync | The PO's record id. It is the row's key, so a renamed PO keeps its row. |

Columns 1–10 are the owner's, in the owner's order and with the owner's headings. Columns 11–13 are the
optional extra columns the owner allowed.

**Telling the two kinds of column apart:**
- **Blue headings** are ERP columns. They carry a warning-only protection, so typing in them shows "this is
  overwritten at the next sync". A wrong value is put right in the ERP; the sheet follows.
- **Yellow headings, on light-yellow cells,** are the manager's columns.

### When a PO stops being active

This is about POs made since 23-12-2026; the older rows always stay (above).

A cancelled or deleted PO's row is taken out and the numbers close up. If the manager had typed anything in that row
(Payment Status, Pending Amount, or a column of their own), the row stays, without a S. No., and Delivery Status says
Cancelled or Not in ERP. Nothing typed is ever lost.

A sync that would take out, or mark as gone, more than 25 rows and 2% of the sheet stops instead: that is a wrong or incomplete
database. `--allow-removals` lets one sync through.

## How the sync works (`src/lib/purchase/gsheet/`)

| File | What it does |
|---|---|
| `numbers.ts` | Which POs, whose, and their order (pure) |
| `columns.ts` | The columns, rows and headings (pure) |
| `rows.ts` | One PO → its row: status mapping, delivery and payment terms, dates as Google serials (pure) |
| `plan.ts` | `planSync()`: given the sheet as read and the ERP's POs, works out the rows to add and take out and the cells that differ (pure; `tests/purchase/gsheet-register.test.ts`) |
| `layout.ts` | The look, as Sheets API requests, sent when the ERP creates or rebuilds the register (pure) |
| `source.ts` | Where the POs come from: this ERP's database, or the copy of the live ERP's POs (local trial) |
| `google.ts` | OAuth 2.0 with a refresh token, `fetch` with retries; no Google library |
| `sync.ts` | One run, the lease and the run log |
| `trigger.ts` | The event hook |

### One run

1. Read the active POs (about 0.25 s).
2. Read the headings and the data rows from the sheet.
3. Plan.
4. Take out and insert rows, after a second look that none has moved. New rows take the format of the row below them.
5. Write only the cells that differ, then the status line.

About 3 s for 2,648 POs; the first fill takes about 7 s.

### Matching

- A row is found by its hidden ERP Ref, or else by PO Number. Sorting, filtering and moving columns are all safe:
  columns are found by their heading in row 3.
- If a heading is renamed or deleted, the sync stops without writing anything and says so in row 2 and on the
  status page.
- If the sheet was re-sorted between the read and the write, the ERP Ref column shows it, and the sync runs again.

### When it runs

- **On every PO write in the ERP** (`syncRegisterAfter` in `app/purchase/orders/actions.ts`), within seconds and
  after the response:
  - save, Approve, Reject, Cancel, Hold, Close, Update Items, delete and the list's bulk actions;
  - Purchase Receipt submit and cancel, which move a PO's status.
- **Every 5 minutes, and within 20 s of any PO change made elsewhere:** `npm run gsheet:sync -- --watch`. It
  compares the count of POs and the newest `updated_at` every 20 s.
- **By a scheduler, where the ERP runs on a server:** `GET /api/purchase/cron/gsheet` with `CRON_SECRET`, every 5 minutes.
  While no PO has changed it reads one row and renews the "last synced" line; it works through every PO when one has
  changed, and once an hour.
- **Sync Now:** ERP › Buying › Purchase Order › ··· › **Google Sheet Register** (`/purchase/orders/google-sheet`).
  The page is the Procurement Manager's (the PURCHASE login) and an admin's alone (`mayOpenPoRegister`). It shows the connection, the sheet's link and the last 15 runs, with errors.

**Never two at once:** a lease in `purchase_settings` (`gsheet.poRegister.lock`, 4 minutes) is shared by the dev
server, the watcher and the scheduler's route. A sync asked for while one is running makes the running one go once more.
This is how a PO approved mid-sync still lands within seconds. Each run's outcome is kept in
`purchase_settings` › `gsheet.poRegister`, together with the spreadsheet id.

### Failures

| What happens | Result |
|---|---|
| No internet, Google returns 5xx / 429 | Retried with growing waits. If it still fails, the run is recorded as failed; the next event or the 5-minute run catches up. |
| Authorisation expired or withdrawn (`invalid_grant`) | Status page: "run `npm run gsheet:connect` again". |
| Sheet deleted, or access lost | Status page says so. `npm run gsheet:sync -- --new-sheet` makes a fresh sheet; the old one, if it still exists, is left untouched. |
| A heading changed | Nothing is written. Row 2 and the status page name the heading to put back. |
| Google not connected | The PO screens work exactly as before; the event hook does nothing. |

In every case the sheet stays usable: the manager can keep typing in it, and row 2 shows how fresh it is.

## Setting it up (once)

1. In Google Cloud, signed in as procurement@pacific-surfaces.com:
   1. Create a project.
   2. Enable the **Google Sheets API**.
   3. Under **Google Auth Platform**, choose Audience **Internal**. If only External is offered, choose External,
      add the account as a test user, then **Publish app**; otherwise the token lapses after 7 days.
   4. Under **Clients › Create client**, choose **Desktop app** and download the JSON.
2. Save the JSON as `data/google/oauth-client.json` (`data/` is gitignored).
3. Run `npm run gsheet:connect` (`-- --no-open` prints the address instead of opening it). It opens Google's consent page; sign in as procurement@ and press Allow. The
   refresh token is saved to `data/google/oauth-token.json` and never printed. A different account is refused.
4. Run `npm run gsheet:sync`. The first run creates the spreadsheet in that Drive and fills it with every active PO.
5. Keep it current with `npm run gsheet:sync -- --watch` alongside `npm run dev`.

**Other switches of `gsheet:sync`:** `--rebuild` lays the sheet out afresh under the same link and keeps what was typed;
`--new-sheet` makes another spreadsheet; `--live-copy` / `--from-erp` choose where the POs come from (next section).

**Scope:** `drive.file`. The ERP can open only the spreadsheets it created itself, nothing else in that Drive.

## The local trial: a copy of the live POs

The owner asked to see the live ERP's POs in the sheet before anything is merged or deployed. This computer's database is
an older copy (3,232 POs to 24-11-2026), and the live ERP has no way to push to the sheet until the code is on it. So the
trial sheet is filled from `data/google/live-pos.json` (gitignored), read from the live ERP on 22-12-2026 at 17:21 IST,
**read-only**, through the owner's own signed-in session:

- the list's own Excel export gave number, supplier, dates, statuses and totals of the 2,648 POs;
- 2,517 of them are the very same version as in the local database (same record id and Last Updated On), which gave their
  terms and GSTIN; the other 131 were opened on the live ERP one by one;
- 60 of the 2,517, picked at random, were opened as well: all 11 values equal on every one.

The sheet remembers its source (`purchase_settings`), so a PO saved on this computer does not reach the trial sheet. The
status line gives the time of the copy. **The copy does not refresh itself:** the 5-minute and on-change syncs of live POs
begin when the code runs on the live ERP.

## Production (ready for review, 22-12-2026; not merged, not deployed)

The live version is a draft pull request, vmundra-pacific/Pacific-ERP#57 (branch `feat/po-google-sheet-register`). Its own
`docs/purchase/17-google-sheet-register.md` has the go-live steps. It differs from the code here:

- **Credentials** are server variables only (`GSHEET_OAUTH_CLIENT_ID`, `GSHEET_OAUTH_CLIENT_SECRET`,
  `GSHEET_OAUTH_REFRESH_TOKEN`, `GSHEET_ACCOUNT`). Without them it is off.
- **The approved sheet is kept:** `GSHEET_SPREADSHEET_ID` names it; the server never makes a second one by itself.
- **The 5-minute run** is a cron, `/api/purchase/cron/gsheet`. While no PO has changed it reads one row; it works through
  every PO when one has changed, and once an hour. The same route is here, for a scheduler to call.
- **The Main ERP's own wiring** (its cron list, its door for schedulers, its View-as guard) is only in that pull request.
- **No live copy:** it always reads the ERP's own database.

**At go-live, stop the trial here:** move `data/google/oauth-token.json` out of this repository once the server has the
token. Otherwise a sync from this computer puts the sheet back to the copy of 22-12-2026.
