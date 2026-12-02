# GSTIN/UIN verification and automatic supplier details

**Status:** built on branch `lane/gstin`, 30-11-2026. Not live, and not checked in a browser: the lane had no
dev server, and no API key. The rules were checked by unit tests with `fetch` and the database mocked.
`scripts/0177` is written and was rehearsed on a throwaway local database. It has **not** been run on Neon.

**The provider is APPYFLOW TECHNOLOGIES' GST verification API** (the owner, 30-11-2026). The old site's own service,
India Compliance's API, was built first and stays as the seam's other provider, not wired in.

The old site ran India Compliance 14.34.6 (Frappe 14.101.1, ERPNext 14.92.14). Its GST Settings:

| Setting | Value |
|---|---|
| `enable_api` | 1 |
| `autofill_party_info` | 1 |
| `validate_gstin_status` | 1 |
| `gstin_status_refresh_interval` | 30 |
| `archive_party_info_days` | 7 |
| `sandbox_mode` | 0 |

India Compliance therefore filled a new supplier from its GSTIN. It also kept each GSTIN's status, and showed and
checked that status. This replicates all of that. Appyflow answers with the same GST-portal taxpayer record India
Compliance read: legal and trade name, status, taxpayer type, principal and additional places of business. That
record is turned into the name, category and addresses exactly as India Compliance's `gstin_info.py` did, so the
result matches the old site's.

The live site's served Supplier and Address scripts (`reference/live-site-2026-11-30/forms/`, fetched 30-11-2026)
are India Compliance v14's own, with no custom script on either; those are what was ported.

## Go-live steps for the owner

1. **Run `scripts/0177-purchase-gstins.sql` on Neon first.** Use the usual way: a rehearsal branch, a backup branch,
   then `npx prisma db execute --schema prisma/schema.prisma --file scripts/0177-purchase-gstins.sql`.
   - The code works without the script. Until it has run, though, nothing is kept, so the automatic lookups are
     skipped rather than spend an API credit on every save and every PO supplier pick:
     - a supplier's or address's GST Category on save (guessed instead, as before);
     - a draft PO's GSTIN status check.
   - Only the lookups a person asks for still run: a GSTIN typed on the creation page, Refresh, and Update Address.
2. **In Vercel → the ERP project → Settings → Environment Variables, add `APPYFLOW_GST_KEY_SECRET`:**
   - Set it to the company's Appyflow `key_secret`, for **Production** only. Appyflow issues it through the form on
     <https://appyflow.in/verify-gst/>; care@appyflow.in is its support.
   - Never put it in the repository, a committed `.env` file, or a Preview environment.
3. **Redeploy production.** Vercel reads environment variables at build and start.

**To try it locally first:**
1. Put the key in this worktree's `.env.local` as `APPYFLOW_GST_KEY_SECRET=…`.
2. Check that it is ignored before relying on it: `git check-ignore -v .env.local` must name `.gitignore` (it does on
   30-11-2026: `.env.local` and `.env*` are listed). Never commit it.
3. Run the dev server, open `/purchase/suppliers/new`, and type a known GSTIN (the old site's example:
   27AAACR6721N1Z2, Rajkamal Bar-Scan Systems Private Limited).
4. Every answered lookup spends a credit.

Remember the repository's `.env` is production by convention (CLAUDE.md): a local dev server against it writes the
kept lookups into Neon's `purchase_gstins` once 0177 is there.

**What it costs.**
- Each lookup Appyflow answers spends one paid request. The 30-11-2026 rates were 50 paise each, or 40 paise for a
  recharge over ₹1,000, plus 18% tax, after 50 free requests.
- A lookup is kept for 7 days, and a status for 30.
- The old site's 730 kept statuses are not loaded (see "Left for later"). So each supplier's first PO pick after go-live
  fetches that supplier's status once.

Without the key, every GSTIN screen says so in plain words: "The GST lookup is not set up yet…", naming
`APPYFLOW_GST_KEY_SECRET`. The format and check-digit checks still work, and the old guesses still apply: GST Category
from the GSTIN's format, PAN and Supplier Type from the GSTIN. The app never invents data: there are no dummy answers
and no hard-coded responses.

## What was built

### 1. The lookup (`src/lib/purchase/gst-api/`)

| File | What |
|---|---|
| `provider.ts` | The one seam: `GstProvider`, which searches one GSTIN and answers the portal's taxpayer record. |
| `appyflow.ts` (server only) | Appyflow's GST verification API: the provider in use. |
| `client.ts` (server only) | Names the provider in use (Appyflow), for the store. |
| `india-compliance.ts` (server only) | India Compliance's public search, as `PublicAPI.get_gstin_info`. Not wired in. |
| `rules.ts` (pure) | `_get_gstin_info`'s transform, the status rules and the field checks. |
| `titlecase.ts` (pure) | India Compliance's `titlecase`. |
| `store.ts` (server only) | The lookup with its memory. |
| `notes.ts` (pure) | The lines under GSTIN and PAN. |

**`appyflow.ts`.** Read from Appyflow's documentation at <https://appyflow.in/verify-gst/> on 30-11-2026; its other
"docs" addresses showed only the home page.
- The request is `POST https://appyflow.in/api/verifyGST` with the JSON body `{ "gstNo": …, "key_secret": … }`. The
  docs allow a GET with the same two in the query string, or a POST; the POST keeps the key out of every URL and log.
- The answer is `{ taxpayerInfo: { gstin, lgnm, tradeNam, ctb, dty, sts, rgdt, cxdt, pradr: { addr, ntr }, adadr, … },
  filing, compliance }`. `taxpayerInfo` is the portal record that India Compliance's search also returned, so
  `rules.ts` reads it unchanged.
- The key is read from `process.env.APPYFLOW_GST_KEY_SECRET` on the server only. It is sent only in the request body,
  and never returned, thrown or logged; any message is scrubbed of it besides.
- Errors. The docs give only `{ "error": true, "message": … }`: no HTTP codes, and no particular messages for a bad
  key, no credits or an unknown GSTIN. So:

  | Cause | What the user is told |
  |---|---|
  | `error: true` | Appyflow's own `message` |
  | `error: true` with no message | "The GST lookup failed (Appyflow gave no reason)." |
  | Any other failing HTTP status | Appyflow's message, else "The GST lookup failed: Appyflow answered 502 Bad Gateway." |
  | The answer was not JSON | "Error parsing response: …" |
  | No `taxpayerInfo` | "Appyflow's answer has no taxpayer details for this GSTIN." |
  | The 20 s wait ran out | "The server took too long to respond" |
  | No connection | "Could not reach Appyflow's GST service. Check the connection and try again." |

  After a timeout or a 5xx answer it leaves the API alone for 60 seconds, as the old site did after a GST server failure.

**`india-compliance.ts`** (not wired in). `GET https://asp.resilient.tech/commonapi/search?action=TP&gstin=…` with
`x-api-key` from `INDIA_COMPLIANCE_API_SECRET` and a fresh 12-hex `requestid`, with India Compliance's own messages
(401/403 GSP, 429 credits exhausted, 403 invalid key, 504 timeout, `GSPGSTDOWN`). A GSTIN unknown to the portal
(`FO8000`) reads as status "Invalid". Switching to it is the one line in `client.ts`.

**`rules.ts`.** The transform gives Rajkamal's answer exactly as the old site did: name, category, status, permanent
address and all addresses. It also holds:
- `_get_address` and `_extract_address_lines`;
- the `dty` → GST Category map;
- the field checks as typed;
- the PO's `validate_gstin_status` messages;
- `is_status_refresh_required` (30 days) and the 7-day archive.

**`titlecase.ts`.** This is Python's `titlecase` package with India Compliance's abbreviations callback (SEZ, GST,
CGST, SGST, IGST, CESS, HSN; `…IDC`).
- It is ported line for line, using the package's branch without the `regex` module. That is the branch the old site
  ran, judged by its stored addresses:
  - 74 address lines are exactly that branch's output and not the other's, from April 2024 to November 2026 (for
    example "Plot NO.111, Sy NO.27 and 32").
  - Of the 45 lines that match only the other (`regex`) branch, one is unmistakably machine-made: "Door No.982/9gm",
    from March 2024. The rest read as typed by hand ("No.432, 1st Floor").
- It was checked against the Python package itself on 3,726 of the old site's supplier names and address lines,
  with 0 differences.

**`store.ts`.** One table, `purchase_gstins` (`scripts/0177`), holds both kinds of memory:
- **The archive.** A search answered in the last 7 days is used again (`archive_party_info_days`). The provider's
  raw taxpayer record is what is kept.
- **The GSTIN doctype.** Each search leaves the GSTIN's status, registration and cancellation dates, and when it
  was fetched.

How each caller uses it:
- `lookupGstinInfo`: `get_gstin_info`.
- `gstinStatus`: `get_gstin_status`. A party's form shows the kept status. A dated draft PO fetches it again when it
  is missing, not Active or Cancelled, or 30 days old. Refresh forces a fetch.
- `lookedUpGstCategory`: the save's `fetch_or_guess_gst_category`. It never fails a save, and waits at most 8 seconds
  (a lookup a person asks for waits 20).

The two automatic lookups, the save's category and the draft PO's status, are skipped while the table cannot be read.

The store reaches the table by raw SQL. Every read and write is caught, so without the table nothing is kept and
nothing breaks.

**Server actions** (`src/app/purchase/suppliers/actions.ts`):
- **`gstinInfoAction`:** the masters gate, inside the View-as seam; a viewer gets the refusal.
- **`gstinStatusAction`:** the view gate, inside the seam; a viewer gets what is kept, and a forced refresh is
  refused.

`tests/purchaseWriteSeam.test.ts` lists `readGstinStatus` among the readers.

### 2. Validation on the field

GSTIN and PAN show their message under the field as soon as they are complete, before Save:
- The check-digit message ("Invalid GSTIN! The check digit validation has failed…").
- "Invalid GSTIN" for no known format.
- "GSTIN/UIN should be 15 characters long".
- "Invalid PAN format".

The save still refuses all of these, as before (`gstin.ts`, unchanged).

The status line under GSTIN on the Supplier and Address forms follows `get_gstin_status_desc`:
- "• Status: Active · updated 3 days ago", with Refresh when the lookup is set up.
- Green for Active, red for Cancelled, grey for Not Available, orange otherwise (Inactive, Suspended, Invalid).

On the PO, picking a supplier or its address checks the supplier GSTIN's status against the PO's Date
(`src/components/purchase/form/triggers.ts`). This is `transaction.js validate_gstin_status`, on a draft of a company
with a GSTIN. It never stops the pick: the old form's dialog becomes a 10-second toast, in India Compliance's words:
- "Supplier GSTIN is Registered on dd-mm-yyyy. Please make sure that the Date is on or after dd-mm-yyyy"
- "Supplier GSTIN is Cancelled from dd-mm-yyyy. Please make sure that the Date is before dd-mm-yyyy"
- "Status of Supplier GSTIN is Inactive"

A status with no registration date gets the server's "Registration date not found for party GSTIN …". No status kept
means nothing is said, which was the old form's "Not Available".

### 3. The Supplier Creation page (`/purchase/suppliers/new`)

The owner: "When clicking + Create New Supplier, either from the Supplier dropdown or the Supplier section, a separate
Supplier Creation page should open."

**How it opens:**
- The Supplier list's "+ Add Supplier" opens this page, not the dialog. `doc/screens.ts` no longer gives the
  suppliers list a quick entry.
- An old `/purchase/suppliers?new=1` redirects here with its other parameters.
- The page is `MasterScreen` with `variant="create"` (`screens.ts` `suppliers.create`), drawn by `MasterForm`. Lane 1's
  hand-off in `MasterForm` therefore applies as for any new record.
- A PO's "+ Create a new Supplier" opens it with `?link_token=…&supplier_name=…`. The name fills Supplier Name, and
  every other parameter is kept (`passThroughParams`).

**The fields,** as India Compliance's quick entry had them:

| Section | Fields |
|---|---|
| Top | GSTIN first, then Supplier Name, Supplier Group, Supplier Type, GST Category and PAN |
| Primary Contact Details | Email ID, Mobile Number |
| Primary Address Details | Address from GSTIN, Preferred Billing / Shipping Address, Postal Code, Address Line 1–2, City/Town, State/Province, Country |

**What a GSTIN fills.** With the lookup set up, a valid GSTIN fills, in place:
- Supplier Name (the legal name; the trade name for a proprietor or HUF);
- GST Category;
- PAN, and Supplier Type from the PAN's 4th character;
- the status line;
- the registered (permanent) address.

With more than one address, "Address from GSTIN" lists them. Typing one's Postal Code picks it too, as `quick_entry.js`
did. Everything stays editable until Save. A GSTIN the portal does not know leaves the typed name and category as
they were.

**Saving** makes the supplier with its primary contact and address, exactly as the quick entry did
(`quickEntryParties`, unchanged). The save takes the GST Category from the lookup (`fetch_or_guess_gst_category`), else
guesses as before.

**"Edit Full Form"** opens `/purchase/suppliers/new?full=1`: the full Supplier form for the other fields. It carries
what was typed (GSTIN, name, group, type, category, country, PAN) and the URL's own parameters (`link_token`).

### 4. The full Supplier form and the Address form

**Supplier** (`party.js`, `supplier.js`):
- A complete GSTIN sets PAN, Supplier Type (`set_party_type`) and the guessed GST Category, and shows the kept status.
- A valid PAN sets the Supplier Type.
- The save fetches or guesses the GST Category.

**Address** (`address.js`, `overrides/address.py`):
- The GSTIN shows its check and kept status.
- GST Category is guessed from the GSTIN, and is Overseas when the Country is not India.
- India Compliance's "Update Address" is a button under GSTIN: it fills the address from the GSTIN's registered
  address. With more than one address, "Address from GSTIN" or the Postal Code picks another.
- A new address made from a supplier takes the supplier's GSTIN and GST Category.
- Saving an address with a new GSTIN gives it, its category and its PAN to each linked supplier that is still
  Unregistered, unless that supplier has another PAN ("Party GSTIN is updated based on Address";
  `masters/address/party-gstin.ts`).

### Shared files touched, kept minimal

| File | Change |
|---|---|
| `MasterForm.tsx` | In `FieldControl` only: a field's `note` lines under it, with an optional button that sets a field, and a Select's `optionsOf`. Also, `dirty` now compares only the layout's fields and tables, so the kept status (`_…` keys, never saved) never makes a form "Not Saved". Nothing near the save hand-off. |
| `MasterScreen.tsx` | The `variant` and `onValues` props. |
| `masters/spec.ts` | `FieldNote`, `note`, `optionsOf`. |
| `screens.ts` | The supplier, creation and address triggers. |
| `doc/screens.ts` | One line: the suppliers list's quick entry removed. |
| `triggers.ts` | The PO's status check. |
| `tests/purchaseWriteSeam.test.ts` | One reader added. |

`QuickEntryDialog.tsx` is unchanged and stays generic. No screen uses it now.

Lane 1 (`lane/create-new`, `docs/purchase/16-create-new-links.md`) opens this page from the PO's Supplier field. Its
hand-off reads `link_token` from the address inside `MasterForm`'s save. Both supplier pages keep that parameter, and
"Edit Full Form" carries it to `?full=1`.

## Script 0177 (not run)

`scripts/0177-purchase-gstins.sql` adds `purchase_gstins`:
- **Columns:** `gstin` (primary key), `status`, `registration_date`, `cancelled_date`, `is_blocked`, `last_updated_on`,
  `info` (jsonb), `info_fetched_at`, `created_at`, `updated_at`.
- **Index:** on `status`.
- **No foreign key.**

The script follows the usual shape:
- additions only;
- one transaction;
- it refuses before writing;
- idempotent;
- one `action_log` row (`0177-purchase-gstins`).

The Prisma model is `PurchaseGstin`, after `PurchaseDocumentRename`. `tests/purchaseSchema0177.test.ts` holds the model
and the script to each other, and the store to the script's columns. Rehearsed twice on a throwaway local Postgres:
one log row, and the store's upsert ran.

## Left for later

- **The old site's 730 GSTIN rows** are not loaded: 721 Active, 6 Cancelled, 3 Suspended, in
  `erpnext_legacy."tabGSTIN"`. The columns hold them as they are. Teaching the importer to load them would make the
  status lines show at once instead of after the first lookup.
- **The PO save's own GSTIN status check** (`validate_gstin_status` on save) is not added. Neither is the status line
  under the PO's Supplier GSTIN. They live in `src/lib/purchase/orders/save.ts` and
  `src/components/purchase/form/OtherTabs.tsx`, outside this lane. India Compliance's server messages for the save:
  - "Party GSTIN {gstin} is registered on {date}. Please make sure that document date is on or after {date}."
  - "Party GSTIN {gstin} is cancelled on {date}. Please make sure that document date is before {date}."
  - "Status of Party GSTIN {gstin} is {status}"

  `rules.ts` `transactionGstinProblem` and `store.ts` `gstinStatus` are ready for them.
- **Other transactions and the date.** India Compliance checked the status on every transaction, the Purchase Receipt
  included (`supplier_gstin` against `posting_date`), and again when the PO's or receipt's date changed. Here only the
  PO's supplier and address picks check it; the Purchase Receipt and the date changes are not done.
- **The previous-GSTIN prompt** is not added: after changing a party's GSTIN, the old site offered to update the other
  documents carrying the old one (`update_docs_with_previous_gstin`).
- **Customers** are not given an address's GSTIN: `PurchaseCustomer` has no GST Category or PAN.
