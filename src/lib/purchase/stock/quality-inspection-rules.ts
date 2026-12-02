// Quality Inspection, the pure rules (ERPNext 14.92.14 stock/doctype/quality_inspection/quality_inspection.py,
// controllers/stock_controller.py validate_inspection and make_quality_inspections). Final audit, 30-11-2026
// (docs/purchase/16): the old site held 2,375 inspections, every one against a Purchase Receipt ("Incoming"),
// one per receipt row, its Sample Size the row's quantity; Stock Settings stopped a receipt whose item asks
// for an inspection before purchase without a submitted, accepted one ("Stop", "Stop").

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);

export class QualityInspectionError extends Error {}

/** The reference types this module holds (the old Select also offered Purchase Invoice, Delivery Note, Sales Invoice, Job Card). */
export const QI_REFERENCE_TYPES = ["Purchase Receipt", "Stock Entry"] as const;

/** Frappe's parse_float on a reading ("1,234.5" → 1234.5). */
const parseFloat_ = (v: string) => Number(v.replace(/,/g, "")) || 0;

/** min_max_criteria_passed: every typed reading between Min and Max. */
function minMaxPassed(r: Doc): boolean {
  for (let i = 1; i <= 10; i++) {
    const v = str(r[`reading_${i}`]);
    if (!v) continue;
    const x = parseFloat_(v);
    if (!(num(r.min_value) <= x && x <= num(r.max_value))) return false;
  }
  return true;
}

/**
 * inspect_and_set_status: a reading not set by hand is Accepted when its value matches (numeric: every
 * reading inside Min–Max; else Reading Value = Value); the inspection is Rejected when any reading is,
 * unless its own status is set by hand. A formula (acceptance_formula, Python) is not evaluated here:
 * such a reading keeps the status it was given (no inspection on the old site used one).
 */
export function inspectAndSetStatus(doc: Doc): { doc: Doc; rejectedNote: boolean } {
  const readings = rowsOf(doc.readings).map((r) => {
    if (num(r.manual_inspection) || num(r.formula_based_criteria)) return r;
    const passed = num(r.numeric) ? minMaxPassed(r) : str(r.reading_value) === str(r.value);
    return { ...r, status: passed ? "Accepted" : "Rejected" };
  });
  let status = str(doc.status);
  let rejectedNote = false;
  if (!num(doc.manual_inspection)) {
    status = "Accepted";
    if (readings.some((r) => str(r.status) === "Rejected")) {
      status = "Rejected";
      rejectedNote = true;
    }
  }
  return { doc: { ...doc, readings, status }, rejectedNote };
}

/** before_submit validate_readings_status_mandatory. */
export function readingsStatusRefusal(doc: Doc): string | null {
  for (const r of rowsOf(doc.readings)) if (!str(r.status)) return `Row #${num(r.idx)}: Status is mandatory`;
  return null;
}

/** The receipt's (or stock entry's) row table and the row's fields for a reference type (update_qc_reference). */
export const QI_ROW_TABLE: Readonly<Record<string, { table: string; parentTable: string; fk: string }>> = {
  "Purchase Receipt": { table: "purchase_receipt_items", parentTable: "purchase_receipts", fk: "receipt_id" },
  "Stock Entry": { table: "purchase_stock_entry_details", parentTable: "purchase_stock_entries", fk: "entry_id" },
};

/** A row of the Create › Quality Inspection(s) dialog: the rows with no inspection yet (has_inspection_required). */
export function rowsNeedingInspection(doctype: string, doc: Doc): { docname: string; item_code: string; item_name: string; qty: number; sample_size: number; description: string; serial_no: string; batch_no: string }[] {
  return rowsOf(doc.items)
    .filter((r) => (doctype === "Stock Entry" ? str(doc.purpose) === "Material Receipt" && str(r.t_warehouse) && !str(r.quality_inspection) : !str(r.quality_inspection)))
    .map((r) => ({
      docname: str(r.name), item_code: str(r.item_code), item_name: str(r.item_name), qty: num(r.qty), sample_size: num(r.sample_quantity),
      description: str(r.description), serial_no: str(r.serial_no), batch_no: str(r.batch_no),
    }));
}

/** make_quality_inspections' check of one dialog row. */
export function sampleSizeRefusal(row: { item_name: string; item_code: string; sample_size: number; qty: number }): string | null {
  if (num(row.sample_size) > num(row.qty)) {
    return `${row.item_name || row.item_code}'s Sample Size (${num(row.sample_size)}) cannot be greater than the Accepted Quantity (${num(row.qty)})`;
  }
  return null;
}

/**
 * validate_inspection for a receipt being submitted (Stock Settings "Stop" and "Stop" on the old site): a row
 * whose item asks for an inspection before purchase needs one, submitted, and not Rejected. Each row's
 * inspection is given as its docstatus and status (null when it does not exist).
 */
export function inspectionRefusal(
  rows: readonly { idx: number; itemCode: string; required: boolean; qi: string; qiDocstatus: number | null; qiStatus: string | null }[],
): string | null {
  for (const r of rows) {
    if (!r.required) continue;
    if (!r.qi) return `Row #${r.idx}: Quality Inspection is required for Item ${r.itemCode}`;
    if (r.qiDocstatus !== 1) return `Row #${r.idx}: Quality Inspection ${r.qi} is not submitted for the item: ${r.itemCode}`;
    if (r.qiStatus === "Rejected") return `Row #${r.idx}: Quality Inspection ${r.qi} was rejected for item ${r.itemCode}`;
  }
  return null;
}
