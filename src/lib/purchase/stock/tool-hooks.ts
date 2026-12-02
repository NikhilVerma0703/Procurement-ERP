// What the generic save (doc/doc-save.ts) runs for the Tools card's DocTypes (final audit, 30-11-2026;
// doc/tool-screens.ts): each DocType's validate, how its record is written, what submitting or cancelling it
// does to other records, and why it may not be cancelled. One registry, so doc-save.ts only dispatches.
// Server-only.
import "server-only";
import { Prisma } from "@prisma/client";
import { applyLandedCost, landedCostCancelRefusal, validateLandedCostVoucher, writeLandedCostVoucher } from "./landed-cost";
import { LandedCostError } from "./landed-cost-rules";
import { applyQualityInspection, validateQualityInspection, writeQualityInspection } from "./quality-inspection";
import { QualityInspectionError } from "./quality-inspection-rules";
import { postStockReconciliation, StockReconciliationError, validateStockReconciliation, writeStockReconciliation } from "./stock-reconciliation";

type Tx = Prisma.TransactionClient;
type Doc = Record<string, unknown>;
type Who = { email: string; stamp: string; now: Date };

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();

/** validate (the DocType's own rules); the document's docstatus is already the one being saved (1 on Submit). */
export const TOOL_RULES: Record<string, (tx: Tx, doc: Doc, ctx: { isNew: boolean; name: string | null }) => Promise<void>> = {
  "Landed Cost Voucher": (tx, doc) => validateLandedCostVoucher(tx, doc),
  "Quality Inspection": (tx, doc) => validateQualityInspection(tx, doc),
  "Stock Reconciliation": (tx, doc) => validateStockReconciliation(tx, doc),
  // quality_inspection_template.py and the add-on's Defects: no rules beyond Frappe's (mandatory, unique name).
};

/** The record and its rows written to the DocType's own tables (as the importer wrote the old ones). */
export const TOOL_WRITERS: Record<string, (tx: Tx, id: string | null, name: string, legacy: Doc) => Promise<string>> = {
  "Landed Cost Voucher": writeLandedCostVoucher,
  "Quality Inspection": writeQualityInspection,
  "Stock Reconciliation": writeStockReconciliation,
};

/** on_submit / on_cancel (doc.docstatus is 1 or 2). */
export const TOOL_AFTER_STATUS: Record<string, (tx: Tx, doc: Doc, who: Who) => Promise<void>> = {
  "Landed Cost Voucher": (tx, doc, who) => applyLandedCost(tx, doc, who),
  "Quality Inspection": (tx, doc, who) => applyQualityInspection(tx, doc, who),
  "Stock Reconciliation": (tx, doc, who) => postStockReconciliation(tx, str(doc.name), doc, who, Number(doc.docstatus) === 2),
};

/** Why a submitted record may not be cancelled (Frappe's linked-document check), or null. */
export const TOOL_CANCEL_REFUSAL: Record<string, (tx: Tx, name: string) => Promise<string | null>> = {
  "Landed Cost Voucher": () => landedCostCancelRefusal(),
};

/** A refusal for the user from one of these DocTypes' rules. */
export const isToolError = (e: unknown): e is Error => e instanceof LandedCostError || e instanceof QualityInspectionError || e instanceof StockReconciliationError;

/** A new record's values beyond its defaults (the form scripts' onload). */
export function toolNewDoc(doctype: string, doc: Doc): void {
  // Stock Reconciliation: its posting time now (set again on save unless "Edit Posting Date and Time").
  if (doctype === "Stock Reconciliation") doc.posting_time = new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 19);
}
