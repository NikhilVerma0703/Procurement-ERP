// One PO → its row of ERP values in the PO Tracking Register. Pure: the loader in
// sync.ts reads the database, this decides what each cell says (docs/17).
import { htmlToText } from "../html";
import { DELIVERY_STATUS, type ColumnKey, type ManualKey } from "./columns";

export type CellValue = string | number;

/** What the register needs of one PO (labels, not Prisma enum keys). */
export interface RegisterSource {
  id: string;
  number: string;
  transactionDate: Date;
  scheduleDate: Date | null;
  supplierName: string;
  /** The login that made the PO, and when: whose POs the sheet takes in (numbers.ts). */
  createdBy: string | null;
  createdAt: Date;
  /** Grand Total in INR: a PO in another currency at its exchange rate. */
  totalInr: number;
  /** ERPNext status label: Draft, To Receive and Bill, … */
  status: string;
  workflowState: "Created" | "Approved" | "Rejected";
  docStatus: "Draft" | "Submitted" | "Cancelled";
  supplierGstin: string | null;
  paymentTermsTemplate: string | null;
  /** The Payment Term of each Payment Schedule row, in row order. */
  paymentScheduleTerms: string[];
  /** The Terms field (Terms and Conditions template), e.g. "Immediate". */
  termsTemplate: string | null;
  /** The Terms and Conditions text (stored rich text). */
  terms: string | null;
}

export type ErpKey = Exclude<ColumnKey, "slNo" | "syncState" | ManualKey>;
export type ErpValues = Record<ErpKey, CellValue>;

const DAY_MS = 86_400_000;
const SHEETS_EPOCH = Date.UTC(1899, 11, 30);

/** A calendar date as Google Sheets stores it (days since 30-12-1899). Dates come from @db.Date: UTC midnight. */
export function toSerial(d: Date): number {
  return Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - SHEETS_EPOCH) / DAY_MS);
}

export function fromSerial(serial: number): Date {
  return new Date(SHEETS_EPOCH + Math.round(serial) * DAY_MS);
}

/** dd-mm-yyyy, the ERP's own date format. */
export function serialToText(serial: number): string {
  const d = fromSerial(serial);
  return `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Delivery Status (owner, 18-12-2026): Created → Pending, Approved → Approved.
 * A cancelled PO says Cancelled whatever its workflow state was; a rejected one, Rejected.
 */
export function deliveryStatusOf(s: Pick<RegisterSource, "workflowState" | "docStatus">): string {
  if (s.docStatus === "Cancelled") return DELIVERY_STATUS.cancelled;
  if (s.workflowState === "Approved") return DELIVERY_STATUS.approved;
  if (s.workflowState === "Rejected") return DELIVERY_STATUS.rejected;
  return DELIVERY_STATUS.pending;
}

const DELIVERY_PREFIX = /^\s*delivery\s*(terms?|period|schedule|time)?\s*[:\-–]\s*/i;

/**
 * Delivery Terms. The PO's Terms field (Terms and Conditions template) is the delivery
 * commitment on this site: 1,794 POs say "Immediate", others "1 WEEK", "2-3 Days",
 * "EX - WORKS", and the PO sheet prints it as DELIVERY TERM. When it is empty, the first
 * line of the Terms and Conditions text that speaks of delivery ("DELIVERY AT PACIFIC",
 * "Delivery Term - 30 days from receipt of the advance payment"), without its
 * "Delivery Term -" label; else blank.
 */
export function deliveryTermsOf(termsTemplate: string | null, termsHtml: string | null): string {
  const tc = termsTemplate?.trim();
  if (tc) return tc;
  for (const raw of htmlToText(termsHtml).split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!/deliver/i.test(line)) continue;
    const text = DELIVERY_PREFIX.test(line) && line.replace(DELIVERY_PREFIX, "").trim() ? line.replace(DELIVERY_PREFIX, "").trim() : line;
    return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
  }
  return "";
}

/** Payment Terms: the template's name; without one, the schedule rows' terms (distinct, in order). */
export function paymentTermsOf(template: string | null, scheduleTerms: string[]): string {
  const t = template?.trim();
  if (t) return t;
  const seen: string[] = [];
  for (const s of scheduleTerms) {
    const v = s?.trim();
    if (v && !seen.includes(v)) seen.push(v);
  }
  return seen.join(" + ");
}

/** The ERP-filled cells of one PO's row. Missing data is a blank cell, never an error. */
export function registerValues(s: RegisterSource): ErpValues {
  return {
    date: toSerial(s.transactionDate),
    poNumber: s.number,
    supplierName: s.supplierName?.trim() ?? "",
    totalAmount: round2(Number.isFinite(s.totalInr) ? s.totalInr : 0),
    paymentTerms: paymentTermsOf(s.paymentTermsTemplate, s.paymentScheduleTerms),
    deliveryTerms: deliveryTermsOf(s.termsTemplate, s.terms),
    deliveryStatus: deliveryStatusOf(s),
    poStatus: s.status,
    supplierGstin: s.supplierGstin?.trim() ?? "",
    expectedDelivery: s.scheduleDate ? toSerial(s.scheduleDate) : "",
    erpRef: s.id,
  };
}
