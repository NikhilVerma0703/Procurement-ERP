// Which action each link search of GET /api/purchase/lookup needs (ERP merge review, 25 Nov 2026).
//
// The route answered every type behind purchaseGate("view"), so a PURCHASE buyer (no "stock" in
// access.ts) could list the Stock module's records through it: gate entries, batches, stock entry
// types. The types below are asked only by the Stock forms (the Gate Entry form, the Purchase
// Receipt form, and the Stock screens drawn from their definitions, all behind "stock"), so the
// route asks purchaseGate("stock") for them; every other type stays on "view", the Buying screens'
// (the PO form, the Buying masters, the list filters). tests/purchase/lookup-access.test.ts runs the
// route for every type and tier, and holds the set to its callers.
//
// PURE AND EDGE-SAFE: no imports but a type.
import type { PurchaseAction } from "./access.ts";

/** The lookup types only a "stock" tier (STORE, ADMIN) may search. */
export const STOCK_LOOKUPS: ReadonlySet<string> = new Set([
  // Stock-module records.
  "gateEntry", // Gate Entries (the receipt's Gate Entry link)
  "batch", // Batches (a receipt row's Batch No, Item Price's batch_no, Serial No's filter)
  "stockEntryType", // Stock Entry Types (Stock Entry's filter)
  // The Stock forms' own pickers: no Buying screen asks them.
  "gateEntryOrder", // the Gate Entry's Po No (POs still to receive)
  "fiscalYear", // the Gate Entry's Financial Year
  "purchaseOrder", // the receipt's Purchase Order to receive against
  // Stock › Settings' forms (doc/screens-stock.ts, 30-11-2026).
  "parentWarehouse", // the Warehouse form's Parent Warehouse (groups only)
  "uomCategory", // UOM Conversion Factor's Category
  "warehouseType", // the Warehouse form's Warehouse Type
  // The Tools card (final audit, 30-11-2026): receipts, inspections and their templates.
  "submittedReceipt", // a Landed Cost Voucher's receipt document
  "qiReference", // a Quality Inspection's reference (receipts, stock entries)
  "qiItem", // a Quality Inspection's item (the reference's rows)
  "receiptRowInspection", // a receipt row's Quality Inspection
  "qiTemplate", // Quality Inspection Template
  "productBundle", // a Material Request's Get Items From › Product Bundle
  "consumptionDepartment", // Stock Consumption's Department (owner, 03-12-2026)
]);

/** The action a search of this lookup type needs. */
export function lookupAction(type: string): PurchaseAction {
  return STOCK_LOOKUPS.has(type) ? "stock" : "view";
}
