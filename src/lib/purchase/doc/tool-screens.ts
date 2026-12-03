// The Stock workspace's Tools card on the old site (Stock Reconciliation, Landed Cost Voucher, Packing Slip,
// Quality Inspection, Quality Inspection Template, Quick Stock Balance) and the add-on's Defects master:
// their screens, drawn from their own definitions like the other Stock screens (doc/screens.ts). Final
// audit, 30-11-2026 (docs/purchase/16): the old records were imported on 25-11-2026 (Landed Cost Voucher
// 382, Quality Inspection 2,375, Stock Reconciliation 305, Packing Slip 78) but had no screen here.
//
// Entered here: Landed Cost Voucher (Thiru R's weekly work: its last on the old site was 30-11-2026),
// Quality Inspection, Stock Reconciliation, Quality Inspection Template, Defects — each with ERPNext
// 14.92's rules (stock/landed-cost.ts, quality-inspection.ts, stock-reconciliation.ts). Shown read-only:
// Packing Slip, which is made from a draft Delivery Note — the Selling side this module does not enter
// (docs/purchase/16, "needs owner decision"). Quick Stock Balance is a tool, not a list (its own page).
// Pure.

import { PURCHASE_PATHS } from "../routes";
import type { DocScreen, GenericStore, TableStore } from "./screens";

const table = (name: string, children: TableStore["children"] = {}): TableStore => ({ kind: "table", table: name, children });
const generic: GenericStore = { kind: "generic" };

export const TOOL_SCREENS: readonly DocScreen[] = [
  {
    key: "stockReconciliations", doctype: "Stock Reconciliation", path: PURCHASE_PATHS.stockReconciliations, card: "Tools",
    store: table("purchase_stock_reconciliations", { items: { table: "purchase_stock_reconciliation_items", fk: "reconciliation_id" } }),
    sort: { field: "modified", order: "desc" }, editable: true,
  },
  {
    key: "landedCostVouchers", doctype: "Landed Cost Voucher", path: PURCHASE_PATHS.landedCostVouchers, card: "Tools",
    store: table("purchase_landed_cost_vouchers", {
      purchase_receipts: { table: "purchase_landed_cost_receipts", fk: "voucher_id" },
      items: { table: "purchase_landed_cost_items", fk: "voucher_id" },
      taxes: { table: "purchase_landed_cost_taxes", fk: "voucher_id" },
    }),
    sort: { field: "modified", order: "desc" }, editable: true,
  },
  {
    key: "packingSlips", doctype: "Packing Slip", path: PURCHASE_PATHS.packingSlips, card: "Tools",
    store: table("purchase_packing_slips", {
      items: { table: "purchase_packing_slip_items", fk: "packing_slip_id" },
      custom_sample_items: { table: "purchase_packing_slip_sample_items", fk: "packing_slip_id" },
    }),
    sort: { field: "modified", order: "desc" }, editable: false,
  },
  {
    key: "qualityInspections", doctype: "Quality Inspection", path: PURCHASE_PATHS.qualityInspections, card: "Tools",
    store: table("purchase_quality_inspections", { readings: { table: "purchase_quality_inspection_readings", fk: "inspection_id" } }),
    sort: { field: "modified", order: "desc" }, editable: true,
  },
  {
    key: "qualityInspectionTemplates", doctype: "Quality Inspection Template", path: PURCHASE_PATHS.qualityInspectionTemplates, card: "Tools",
    store: generic, sort: { field: "modified", order: "desc" }, editable: true,
  },
  { key: "defects", doctype: "Defects", path: PURCHASE_PATHS.defects, card: "Tools", store: generic, sort: { field: "modified", order: "desc" }, editable: true },
  // Stock Consumption's departments (owner, 03-12-2026): the Consumables ERP's eight, kept as a master the store edits.
  {
    key: "consumptionDepartments", doctype: "Consumption Department", path: PURCHASE_PATHS.consumptionDepartments, card: "Settings",
    store: generic, sort: { field: "department_name", order: "asc" }, editable: true,
  },
];
