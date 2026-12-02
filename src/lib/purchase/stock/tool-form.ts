// The Tools card's forms in the browser (final audit, 30-11-2026; doc/tool-screens.ts): what each link searches
// (the form scripts' set_query), which row fields ask the server for values, and the totals the forms kept live.
// doc/master-form.ts dispatches here. Pure.
//
//   * Landed Cost Voucher (landed_cost_voucher.js): a receipt document is a submitted Purchase Receipt of the
//     company; the shares follow every change of a charge, of Distribute Charges Based On, or of the rows.
//   * Quality Inspection (quality_inspection.js): the reference is a Purchase Receipt or Stock Entry not
//     cancelled; the item one of its rows still without an inspection (item_query); the template's own list.
//   * Stock Reconciliation (stock_reconciliation.js): items are stock items; a row's item or warehouse asks the
//     server for the stock then (get_stock_balance_for); amount and differences follow qty and rate.

import type { LayoutField } from "../doc/layout";
import { computeLandedCost } from "./landed-cost-rules";

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const r3 = (n: number) => Math.round(n * 1e3) / 1e3;

export interface ToolLookup {
  type: string;
  params?: Record<string, string | null>;
}

/** A link's search on these forms; undefined when the DocType's own rules do not narrow it. */
export function toolLookup(doctype: string, table: string | null, f: LayoutField, doc: Doc, row?: Doc): ToolLookup | null | undefined {
  if (doctype === "Landed Cost Voucher" && table === "purchase_receipts" && f.fieldname === "receipt_document") {
    return str(row?.receipt_document_type) === "Purchase Receipt" ? { type: "submittedReceipt", params: { company: str(doc.company) || null } } : null;
  }
  if (doctype === "Quality Inspection" && table === null) {
    if (f.fieldname === "reference_name") return str(doc.reference_type) ? { type: "qiReference", params: { doctype: str(doc.reference_type) } } : null;
    if (f.fieldname === "item_code" && str(doc.reference_name)) {
      return { type: "qiItem", params: { doctype: str(doc.reference_type), parent: str(doc.reference_name), inspection_type: str(doc.inspection_type) || null } };
    }
    if (f.fieldname === "quality_inspection_template") return { type: "qiTemplate" };
    if (f.fieldname === "batch_no") return { type: "batch", params: { item: str(doc.item_code) || null } };
  }
  if (doctype === "Stock Reconciliation" && table === "items" && f.fieldname === "item_code") return { type: "stdItem", params: { stock: "1" } };
  return undefined;
}

/** The row fields that ask the server for the row's values. */
export const TOOL_ROW_DETAIL_FIELDS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "Stock Reconciliation": { items: ["item_code", "warehouse"] },
};

/** A row's own arithmetic. */
export function toolRowAfterChange(doctype: string, table: string, row: Doc, fieldname: string): Doc | undefined {
  if (doctype === "Stock Reconciliation" && table === "items" && ["qty", "valuation_rate", "item_code", "warehouse"].includes(fieldname)) {
    const amount = r3(r3(num(row.qty)) * r3(num(row.valuation_rate)));
    const current = r3(r3(num(row.current_qty)) * r3(num(row.current_valuation_rate)));
    return { ...row, amount, current_amount: current, quantity_difference: String(r3(num(row.qty) - num(row.current_qty))), amount_difference: r3(amount - current) };
  }
  return undefined;
}

/** The totals a form keeps live (undefined: not one of these). Never throws: the server gives the refusals. */
export function toolRecompute(doctype: string, doc: Doc): Doc | undefined {
  if (doctype === "Landed Cost Voucher") {
    try {
      return computeLandedCost(doc, "INR");
    } catch {
      return doc;
    }
  }
  return undefined;
}

/**
 * A cell's change that moves the parent too (undefined: none). The add-on's qc.js on the Quality Inspection Reading:
 * a reading's Status (item_status) or Bag Weight, on an inspection with a reference, re-sets the Sample Size — to
 * the sum of every reading's Bag Weight when this reading's Status is "Yes", else to the Sample Size less this
 * reading's Bag Weight (live site's script, 30-11-2026).
 */
export function toolCellAfterChange(doctype: string, doc: Doc, table: string, index: number, fieldname: string): Doc | undefined {
  if (doctype !== "Quality Inspection" || table !== "readings" || !["item_status", "bag_weight"].includes(fieldname) || !str(doc.reference_name)) return undefined;
  const rows = Array.isArray(doc.readings) ? (doc.readings as Doc[]) : [];
  const row = rows[index];
  if (!row) return undefined;
  const sample = str(row.item_status) === "Yes" ? rows.reduce((s, r) => s + num(r.bag_weight), 0) : num(doc.sample_size) - num(row.bag_weight);
  return { ...doc, sample_size: r3(sample) };
}
