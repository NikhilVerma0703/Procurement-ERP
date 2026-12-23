// The PO Tracking Register's shape (docs/17-google-sheet-register.md). Pure: no I/O.
//
// Owner decision (18-12-2026): the ten columns below come first, in exactly this
// order and with exactly these headings, followed by three the owner allowed us to
// add (PO Status, Supplier GSTIN, Expected Delivery Date) and one hidden key.
// The sync finds every column by a tag Google keeps on it (else by its heading in row 3),
// so a column added, moved or renamed does not break it; a column deleted stops the sync
// with a message on the sheet instead of writing into the wrong one.
// 22-12-2026, owner: one tab only (the Corrections and Guide tabs and the legend row are
// gone), Sl. No. 1 = the latest PO, larger text.
// 23-12-2026, owner: Payment Status is typed freely (its dropdown is gone); Invoice Receipt Status,
// right after Delivery Status, is a Yes / No dropdown kept by Finance/Accounts. Every cell can be
// edited and the edit stays (marks.ts).

export const REGISTER_TITLE = "PACIFIC ENGINEERED SURFACES – PURCHASE ORDER TRACKING REGISTER";

export const REGISTER_TAB = "PO Register";

/** The register tab's fixed id, set when the spreadsheet is made: renamed by hand, it is still found. */
export const REGISTER_SHEET_ID = 0;
/** The Corrections and Guide tabs of the first layout, taken out by a rebuild. */
export const OLD_SHEET_IDS = [1, 2] as const;

/** Rows of the register tab, 1-based as the sheet shows them. */
export const TITLE_ROW = 1;
export const STATUS_ROW = 2;
export const HEADER_ROW = 3;
export const FIRST_DATA_ROW = 4;

export type ColumnKey =
  | "slNo"
  | "date"
  | "poNumber"
  | "supplierName"
  | "totalAmount"
  | "paymentTerms"
  | "deliveryTerms"
  | "paymentStatus"
  | "pendingAmount"
  | "deliveryStatus"
  | "invoiceReceipt"
  | "poStatus"
  | "supplierGstin"
  | "expectedDelivery"
  | "erpRef"
  | "syncState";

/**
 * Who fills a column:
 *   auto   — the sync numbers the rows (Sl. No.): the latest PO is 1, so every number moves up by
 *            one when a PO is added;
 *   erp    — the ERP; brought up to date on every sync, but for a cell edited by hand;
 *   manual — people, by hand (the Procurement Manager; Finance/Accounts for Invoice Receipt Status);
 *            the sync never writes it after adding the row;
 *   hidden — the ERP's own record id, the key that survives a PO being renamed, and the marks that
 *            tell which cells were edited by hand.
 */
export type Filler = "auto" | "erp" | "manual" | "hidden";
export type CellType = "serial" | "text" | "date" | "money";

export interface RegisterColumn {
  key: ColumnKey;
  header: string;
  filler: Filler;
  type: CellType;
  width: number;
  align: "LEFT" | "CENTER" | "RIGHT";
  /** Where the value comes from. */
  source: string;
}

export const REGISTER_COLUMNS: readonly RegisterColumn[] = [
  { key: "slNo", header: "Sl. No.", filler: "auto", type: "serial", width: 86, align: "CENTER",
    source: "Numbered by the sync: the latest PO number is 1." },
  { key: "date", header: "Date", filler: "erp", type: "date", width: 126, align: "CENTER",
    source: "Purchase Order › Details › Date." },
  { key: "poNumber", header: "PO Number", filler: "erp", type: "text", width: 232, align: "LEFT",
    source: "The PO's number, e.g. PUR-ORD/26-27/02644." },
  { key: "supplierName", header: "Supplier Name", filler: "erp", type: "text", width: 380, align: "LEFT",
    source: "Purchase Order › Details › Supplier (its name)." },
  { key: "totalAmount", header: "Total Amount (INR)", filler: "erp", type: "money", width: 190, align: "RIGHT",
    source: "Purchase Order › Details › Totals › Grand Total, in INR (a PO in another currency: at its exchange rate)." },
  { key: "paymentTerms", header: "Payment Terms", filler: "erp", type: "text", width: 430, align: "LEFT",
    source: "Purchase Order › Terms › Payment Terms Template; when it is empty, the Payment Term of each Payment Schedule row." },
  { key: "deliveryTerms", header: "Delivery Terms", filler: "erp", type: "text", width: 230, align: "LEFT",
    source: "Purchase Order › Terms › Terms & Conditions › Terms (e.g. Immediate) — the line the PO sheet prints as DELIVERY TERM. When it is empty, the first line of the Terms and Conditions text that speaks of delivery." },
  { key: "paymentStatus", header: "Payment Status", filler: "manual", type: "text", width: 180, align: "CENTER",
    source: "Entered by the Procurement Manager. Blank when the PO is added; never changed by the sync." },
  { key: "pendingAmount", header: "Pending Amount (INR)", filler: "manual", type: "money", width: 190, align: "RIGHT",
    source: "Entered by the Procurement Manager. Blank when the PO is added; never changed by the sync." },
  { key: "deliveryStatus", header: "Delivery Status", filler: "erp", type: "text", width: 160, align: "CENTER",
    source: "The PO's workflow state: Created → Pending, Approved → Approved (also Rejected, Cancelled; Not in ERP when the PO was deleted there)." },
  { key: "invoiceReceipt", header: "Invoice Receipt Status", filler: "manual", type: "text", width: 180, align: "CENTER",
    source: "Yes or No, picked by the Finance/Accounts Manager. Blank when the PO is added; never changed by the sync." },
  { key: "poStatus", header: "PO Status", filler: "erp", type: "text", width: 200, align: "CENTER",
    source: "The PO's status in the ERP list: Draft, To Receive and Bill, To Bill, Completed, On Hold, Closed, Cancelled." },
  { key: "supplierGstin", header: "Supplier GSTIN", filler: "erp", type: "text", width: 210, align: "CENTER",
    source: "Purchase Order › Address & Contact › Supplier GSTIN." },
  { key: "expectedDelivery", header: "Expected Delivery Date", filler: "erp", type: "date", width: 170, align: "CENTER",
    source: "Purchase Order › Details › Required By." },
  { key: "erpRef", header: "ERP Ref", filler: "hidden", type: "text", width: 110, align: "LEFT",
    source: "The ERP's internal id of the PO (hidden column): how the sync finds the row again, even after a PO is renamed." },
  { key: "syncState", header: "ERP Sync", filler: "hidden", type: "text", width: 110, align: "LEFT",
    source: "Marks of what the sync last put in the row's cells (hidden column): a cell that differs was edited by hand and is left alone." },
];

export const COLUMN_BY_KEY = Object.fromEntries(REGISTER_COLUMNS.map((c) => [c.key, c])) as Record<ColumnKey, RegisterColumn>;

/** The columns the sync writes (everything but those kept by hand). */
export const ERP_KEYS = REGISTER_COLUMNS.filter((c) => c.filler === "erp" || c.key === "erpRef").map((c) => c.key);

/** The columns kept by hand: carried over a rebuild, never written otherwise. */
export type ManualKey = "paymentStatus" | "pendingAmount" | "invoiceReceipt";
export const MANUAL_KEYS = REGISTER_COLUMNS.filter((c) => c.filler === "manual").map((c) => c.key) as ManualKey[];

/** The columns the sync fills, where a value edited by hand stays (marks.ts). */
export type TrackedKey = Exclude<ColumnKey, ManualKey | "erpRef" | "syncState">;
export const TRACKED_KEYS = REGISTER_COLUMNS.filter((c) => c.filler === "auto" || c.filler === "erp").map((c) => c.key) as TrackedKey[];

/** The tag (Google's "developer metadata") on each column, its ColumnKey as the value. */
export const COLUMN_TAG = "poRegisterColumn";

/** Delivery Status values (owner, 18-12-2026: Created → Pending, Approved → Approved). */
export const DELIVERY_STATUS = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  notInErp: "Not in ERP",
  duplicate: "Duplicate row",
} as const;

/** The Invoice Receipt Status dropdown, the sheet's only one: nothing else is accepted (owner, 23-12-2026). */
export const INVOICE_RECEIPT_CHOICES = ["Yes", "No"] as const;

/** 0-based column index → A1 letters (0 → A, 25 → Z, 26 → AA). */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** A tab's title quoted for an A1 range ('PO Register'!A4:N9). */
export function quoteTab(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}
