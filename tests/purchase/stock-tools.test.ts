// The Stock workspace's Tools card (final audit, 30-11-2026; docs/purchase/16): Landed Cost Voucher, Quality
// Inspection, Stock Reconciliation, Quality Inspection Template, Packing Slip, Quick Stock Balance and Defects —
// their screens, the rules ported from ERPNext 14.92.14, and figures the old site stored.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { lookupFor, recompute, rowAfterChange, ROW_DETAIL_FIELDS } from "@/lib/purchase/doc/master-form";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import { DOC_SCREENS, layoutOf, screenBySegment } from "@/lib/purchase/doc/screens";
import { TOOL_SCREENS } from "@/lib/purchase/doc/tool-screens";
import { LIKE_DOCTYPE } from "@/lib/purchase/like-rules";
import { STOCK_LOOKUPS } from "@/lib/purchase/lookup-access";
import { PURCHASE_MODULES, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { newWarehouseState, processEntry } from "@/lib/purchase/stock/ledger-engine";
import { checkApplicableCharges, computeLandedCost, distributeCharges, LandedCostError, landedAmounts } from "@/lib/purchase/stock/landed-cost-rules";
import {
  inspectAndSetStatus, inspectionRefusal, readingsStatusRefusal, rowsNeedingInspection, sampleSizeRefusal,
} from "@/lib/purchase/stock/quality-inspection-rules";
import { receiptStockEntries, receiptValuation } from "@/lib/purchase/stock/receipt-doc";

describe("the Tools card", () => {
  it("lists the old workspace's Tools in its order, each opening its screen", () => {
    const tools = PURCHASE_MODULES.find((m) => m.key === "stock")!.groups.find((g) => g.label === "Tools")!;
    expect(tools.rows.map((r) => [r.label, r.href])).toEqual([
      ["Stock Reconciliation", PURCHASE_PATHS.stockReconciliations],
      ["Landed Cost Voucher", PURCHASE_PATHS.landedCostVouchers],
      ["Packing Slip", PURCHASE_PATHS.packingSlips],
      ["Quality Inspection", PURCHASE_PATHS.qualityInspections],
      ["Quality Inspection Template", PURCHASE_PATHS.qualityInspectionTemplates],
      ["Quick Stock Balance", PURCHASE_PATHS.quickStockBalance],
    ]);
  });

  it("draws every one from its own definition (QI Template and Quick Stock Balance from the 30-11-2026 backup)", () => {
    for (const s of TOOL_SCREENS) {
      expect(DOC_SCREENS).toContain(s);
      expect(screenBySegment(s.path.slice("/purchase/".length))).toBe(s);
      expect(layoutOf(s).doctype).toBe(s.doctype);
      expect(LIKE_DOCTYPE[s.key as keyof typeof LIKE_DOCTYPE]).toBe(s.doctype);
    }
    expect(LAYOUTS["Quality Inspection Template"].autoname).toBe("field:quality_inspection_template_name");
    expect(LAYOUTS["Item Quality Inspection Parameter"].istable).toBe(true);
    expect(LAYOUTS["Quick Stock Balance"].issingle).toBe(true);
    expect(LAYOUTS["Quick Stock Balance"].fields.filter((f) => f.label).map((f) => f.label)).toEqual([
      "Warehouse", "Date", "Item Barcode", "Item Code", "Item Name", "Item Description", "Image View", "Available Quantity", "Stock Value",
    ]);
  });

  it("enters the ones this module can hold, and shows Packing Slip (made from a Delivery Note) read-only", () => {
    const editable = Object.fromEntries(TOOL_SCREENS.map((s) => [s.doctype, s.editable]));
    expect(editable).toEqual({
      "Stock Reconciliation": true, "Landed Cost Voucher": true, "Packing Slip": false, "Quality Inspection": true, "Quality Inspection Template": true, Defects: true,
      "Consumption Department": true,
    });
  });

  it("keeps each typed table's child rows where the importer put them", () => {
    const lcv = TOOL_SCREENS.find((s) => s.doctype === "Landed Cost Voucher")!;
    expect(lcv.store).toEqual({
      kind: "table", table: "purchase_landed_cost_vouchers",
      children: {
        purchase_receipts: { table: "purchase_landed_cost_receipts", fk: "voucher_id" },
        items: { table: "purchase_landed_cost_items", fk: "voucher_id" },
        taxes: { table: "purchase_landed_cost_taxes", fk: "voucher_id" },
      },
    });
  });

  it("searches its links with the form scripts' filters, all behind the Stock action", () => {
    const lcv = LAYOUTS["Landed Cost Purchase Receipt"].fields.find((f) => f.fieldname === "receipt_document")!;
    expect(lookupFor("Landed Cost Voucher", "purchase_receipts", lcv, { company: "C" }, { receipt_document_type: "Purchase Receipt" })).toEqual({ type: "submittedReceipt", params: { company: "C" } });
    expect(lookupFor("Landed Cost Voucher", "purchase_receipts", lcv, {}, { receipt_document_type: "Purchase Invoice" })).toBeNull();
    const ref = LAYOUTS["Quality Inspection"].fields.find((f) => f.fieldname === "reference_name")!;
    expect(lookupFor("Quality Inspection", null, ref, { reference_type: "Purchase Receipt" })).toEqual({ type: "qiReference", params: { doctype: "Purchase Receipt" } });
    const item = LAYOUTS["Quality Inspection"].fields.find((f) => f.fieldname === "item_code")!;
    expect(lookupFor("Quality Inspection", null, item, { reference_type: "Purchase Receipt", reference_name: "PR/1", inspection_type: "Incoming" })?.type).toBe("qiItem");
    for (const t of ["submittedReceipt", "qiReference", "qiItem", "receiptRowInspection", "qiTemplate"]) expect(STOCK_LOOKUPS.has(t), t).toBe(true);
    expect(ROW_DETAIL_FIELDS["Stock Reconciliation"]).toEqual({ items: ["item_code", "warehouse"] });
  });
});

describe("Landed Cost Voucher (landed_cost_voucher.py)", () => {
  // MAT-LCV-2026-00065 (30-11-2026, on the old site): 331 of charges over five rows, by Amount.
  const rows = [[739.01, 591947.01], [89.25, 71489.25], [138.665, 111070.665], [87, 69687], [1011.72, 810387.72]].map(([qty, amount]) => ({ qty, amount }));
  const voucher = { distribute_charges_based_on: "Amount", taxes: [{ amount: 331, account_currency: "INR" }], items: rows };

  it("shares the charges as the old site stored them (370 of its 382 vouchers equal; the 12 others were 2024's 2 decimals)", () => {
    const d = computeLandedCost(voucher, "INR");
    expect(d.total_taxes_and_charges).toBe(331);
    expect((d.items as { applicable_charges: number }[]).map((r) => r.applicable_charges)).toEqual([118.419, 14.301, 22.22, 13.941, 162.119]);
    expect(checkApplicableCharges(d).items).toEqual(d.items);
  });

  it("by Qty, and by hand (one charge only; the shares must add up)", () => {
    const byQty = distributeCharges({ distribute_charges_based_on: "Qty", total_taxes_and_charges: 100, taxes: [{}], items: [{ qty: 1 }, { qty: 2 }] });
    expect((byQty.items as { applicable_charges: number }[]).map((r) => r.applicable_charges)).toEqual([33.333, 66.667]);
    const manual = { distribute_charges_based_on: "Distribute Manually", total_taxes_and_charges: 100, taxes: [{}], items: [{ applicable_charges: 60 }, { applicable_charges: 40 }] };
    expect(distributeCharges(manual).items).toEqual(manual.items);
    expect(() => checkApplicableCharges({ ...manual, taxes: [{}, {}] })).toThrow(/Please keep one Applicable Charges/);
    expect(() => checkApplicableCharges({ ...manual, items: [{ applicable_charges: 60 }, { applicable_charges: 30 }] })).toThrow(
      "Total Applicable Charges in Purchase Receipt Items table must be same as Total Taxes and Charges",
    );
  });

  it("refuses to share over a total of 0, with the old message", () => {
    expect(() => distributeCharges({ distribute_charges_based_on: "Amount", total_taxes_and_charges: 10, taxes: [{}], items: [{ amount: 0 }] })).toThrow(LandedCostError);
  });

  it("a charge in another currency counts at its exchange rate", () => {
    const d = computeLandedCost({ distribute_charges_based_on: "Qty", taxes: [{ amount: 10, account_currency: "USD", exchange_rate: 84.5 }], items: [{ qty: 1 }] }, "INR");
    expect(d.total_taxes_and_charges).toBe(845);
  });

  it("re-values the receipt as the old site did: PR/25-26/MM-03481 with MAT-LCV-2026-00064 → 619.444444", () => {
    const landed = landedAmounts([{ receiptItem: "h6vbn60su3", charges: 1000 }]);
    const doc = {
      name: "PR/25-26/MM-03481", company: "Pacific Engineered Surfaces Private Limited", posting_date: "2026-11-28", posting_time: "12:04:45",
      items: [{ name: "h6vbn60su3", item_code: "PPGL Sheets", qty: 22.5, conversion_factor: 1, base_net_amount: 12937.5, warehouse: "Stores - PESPL", stock_uom: "Kg", landed_cost_voucher_amount: landed.get("h6vbn60su3") }],
      taxes: [],
    };
    const valued = receiptValuation(doc, () => true, 3);
    expect((valued.items as { valuation_rate: number }[])[0].valuation_rate).toBe(619.444444);
    // …and its stock entry is posted again at that rate (MAT-SLE-2026-03688 on the old site).
    expect(receiptStockEntries(valued, () => true)).toEqual([
      expect.objectContaining({ itemCode: "PPGL Sheets", warehouse: "Stores - PESPL", actualQty: 22.5, incomingRate: 619.444444, voucherType: "Purchase Receipt", voucherNo: "PR/25-26/MM-03481" }),
    ]);
  });

  it("keeps the form's totals live and never throws in the browser", () => {
    expect((recompute("Landed Cost Voucher", voucher).items as { applicable_charges: number }[])[4].applicable_charges).toBe(162.119);
    expect(recompute("Landed Cost Voucher", { distribute_charges_based_on: "Amount", taxes: [{ amount: 5 }], items: [{ amount: 0 }] })).toBeTruthy();
  });
});

describe("Quality Inspection (quality_inspection.py, stock_controller.py)", () => {
  it("accepts the old site's readings (numeric, no readings typed): 32,786 of 32,786 were Accepted", () => {
    const r = inspectAndSetStatus({ manual_inspection: 0, readings: [{ idx: 1, specification: "Pass", numeric: 1, bag_weight: 25, item_status: "Yes" }] });
    expect(r.doc.status).toBe("Accepted");
    expect((r.doc.readings as { status: string }[])[0].status).toBe("Accepted");
  });

  it("rejects a reading outside Min–Max, or a value that differs, unless set by hand", () => {
    const out = inspectAndSetStatus({ readings: [{ numeric: 1, min_value: 1, max_value: 2, reading_1: "3" }] });
    expect([out.doc.status, out.rejectedNote]).toEqual(["Rejected", true]);
    expect(inspectAndSetStatus({ readings: [{ numeric: 0, value: "OK", reading_value: "OK" }] }).doc.status).toBe("Accepted");
    expect(inspectAndSetStatus({ manual_inspection: 1, status: "Accepted", readings: [{ numeric: 1, min_value: 1, max_value: 2, reading_1: "3" }] }).doc.status).toBe("Accepted");
    expect(inspectAndSetStatus({ readings: [{ manual_inspection: 1, status: "Accepted", numeric: 1, min_value: 1, max_value: 2, reading_1: "3" }] }).doc.status).toBe("Accepted");
  });

  it("needs every reading's status before submitting", () => {
    expect(readingsStatusRefusal({ readings: [{ idx: 2, status: "" }] })).toBe("Row #2: Status is mandatory");
    expect(readingsStatusRefusal({ readings: [{ idx: 1, status: "Accepted" }] })).toBeNull();
  });

  it("stops a receipt whose item asks for an inspection (Stock Settings: Stop, Stop)", () => {
    const row = { idx: 1, itemCode: "Resin", required: true };
    expect(inspectionRefusal([{ ...row, qi: "", qiDocstatus: null, qiStatus: null }])).toBe("Row #1: Quality Inspection is required for Item Resin");
    expect(inspectionRefusal([{ ...row, qi: "QA1", qiDocstatus: 0, qiStatus: "Accepted" }])).toBe("Row #1: Quality Inspection QA1 is not submitted for the item: Resin");
    expect(inspectionRefusal([{ ...row, qi: "QA1", qiDocstatus: 1, qiStatus: "Rejected" }])).toBe("Row #1: Quality Inspection QA1 was rejected for item Resin");
    expect(inspectionRefusal([{ ...row, qi: "QA1", qiDocstatus: 1, qiStatus: "Accepted" }])).toBeNull();
    expect(inspectionRefusal([{ ...row, required: false, qi: "", qiDocstatus: null, qiStatus: null }])).toBeNull();
  });

  it("offers the rows without an inspection in Create › Quality Inspection(s), and checks the sample size", () => {
    const rows = rowsNeedingInspection("Purchase Receipt", { items: [{ name: "a", item_code: "X", qty: 5 }, { name: "b", item_code: "Y", qty: 2, quality_inspection: "QA" }] });
    expect(rows.map((r) => r.docname)).toEqual(["a"]);
    expect(sampleSizeRefusal({ item_name: "X", item_code: "X", sample_size: 6, qty: 5 })).toBe("X's Sample Size (6) cannot be greater than the Accepted Quantity (5)");
    expect(sampleSizeRefusal({ item_name: "X", item_code: "X", sample_size: 5, qty: 5 })).toBeNull();
  });
});

describe("Stock Reconciliation (stock_reconciliation.py)", () => {
  it("keeps a row's amount and differences as its quantity and rate change", () => {
    const r = rowAfterChange("Stock Reconciliation", "items", { qty: 100, valuation_rate: 2800, current_qty: 40, current_valuation_rate: 2500 }, "qty");
    expect(r).toMatchObject({ amount: 280000, current_amount: 100000, quantity_difference: "60", amount_difference: 180000 });
  });

  it("sets the warehouse to the row's quantity at its rate (the ledger engine, as MAT-RECO-2024-00290 posted 100 @ 2800)", () => {
    const w = newWarehouseState();
    processEntry(w, { voucherType: "Purchase Receipt", voucherNo: "PR", actualQty: 40, incomingRate: 2500, outgoingRate: 0, batchNo: null, serialNo: null, company: "C", qtyAfterTransaction: 0, valuationRate: 0 }, ctx(w), new Map());
    const res = processEntry(w, { voucherType: "Stock Reconciliation", voucherNo: "RECO", actualQty: 0, incomingRate: 0, outgoingRate: 0, batchNo: null, serialNo: null, company: "C", qtyAfterTransaction: 100, valuationRate: 2800 }, ctx(w), new Map());
    expect([res.qtyAfterTransaction, res.valuationRate, res.stockValue, res.stockValueDifference]).toEqual([100, 2800, 280000, 180000]);
    expect(res.stockQueue).toEqual([[100, 2800]]);
  });
});

function ctx(w: { valuationRate: number }) {
  return { batchwise: () => false, serial: () => null, fallbackRate: () => w.valuationRate, floatPrecision: 3, currencyPrecision: 3 };
}

describe("scripts/0182 (the old site's Defects, data only, not run here)", () => {
  const sql = readFileSync(fileURLToPath(new URL("../../scripts/0182-purchase-defects.sql", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
  it("loads the 26 old records into purchase_documents, idempotently, with one action_log row", () => {
    expect(sql.match(/^ {2}\('/gm)?.length).toBe(26);
    expect(sql).toContain("ON CONFLICT (doctype, erpnext_name) DO NOTHING");
    expect(sql).toContain("'0182-purchase-defects'");
    expect(sql).toMatch(/HAVING count\(\*\) > 0\s+OR NOT EXISTS/);
    expect(sql).not.toMatch(/\b(ALTER|DROP|CREATE)\s+(TABLE|INDEX|TYPE)\b(?! added)/);
    expect(sql.trim().startsWith("--")).toBe(true);
    expect(sql).toMatch(/BEGIN;[\s\S]*COMMIT;\s*$/);
  });
});

describe("the Stock lists' Actions › Edit (list_view.js is_field_editable)", () => {
  it("offers the named value fields that are neither hidden nor read only", async () => {
    const { bulkEditFields, bulkEditField } = await import("@/lib/purchase/doc/bulk-edit");
    const lcv = bulkEditFields(LAYOUTS["Landed Cost Voucher"]).map((f) => f.fieldname);
    expect(lcv).toEqual(["naming_series", "company", "posting_date", "distribute_charges_based_on"]);
    const qi = bulkEditFields(LAYOUTS["Quality Inspection"]).map((f) => f.fieldname);
    expect(qi).toContain("status");
    expect(qi).not.toContain("item_name"); // read only (fetched)
    expect(qi).not.toContain("readings"); // a table
    expect(qi).not.toContain("quality_inspection_template"); // hidden (property setter)
    const sr = TOOL_SCREENS.find((s) => s.doctype === "Stock Reconciliation")!;
    expect(bulkEditField(sr, "custom_supplier")).toBe("custom_supplier");
    expect(bulkEditField(sr, "difference_amount")).toBeNull();
  });
});

describe("the search box knows the Stock Transactions and Tools", () => {
  it("lists them for the storekeeper, New only where records are entered, nothing for a buyer", async () => {
    const { searchScope } = await import("@/lib/purchase/search/awesome");
    const store = searchScope({ role: "STORE" }).doctypes;
    const lcv = store.find((d) => d.doctype === "Landed Cost Voucher")!;
    expect([lcv.list, lcv.create]).toEqual([PURCHASE_PATHS.landedCostVouchers, `${PURCHASE_PATHS.landedCostVouchers}/new`]);
    expect(store.find((d) => d.doctype === "Packing Slip")?.create).toBeUndefined();
    expect(store.map((d) => d.doctype)).toEqual(expect.arrayContaining(["Material Request", "Stock Entry", "Quality Inspection", "Stock Reconciliation", "Defects"]));
    expect(searchScope({ role: "PURCHASE" }).doctypes.some((d) => d.doctype === "Landed Cost Voucher")).toBe(false);
  });
});

describe("the add-on's qc.js on a Quality Inspection's readings (live site, 30-11-2026)", () => {
  it("re-sets the Sample Size from the bag weights", async () => {
    const { toolCellAfterChange } = await import("@/lib/purchase/stock/tool-form");
    const doc = { reference_name: "PR/1", sample_size: 100, readings: [{ bag_weight: 25, item_status: "Yes" }, { bag_weight: 24.5, item_status: "Yes" }] };
    expect(toolCellAfterChange("Quality Inspection", doc, "readings", 1, "bag_weight")?.sample_size).toBe(49.5);
    const no = { ...doc, readings: [{ bag_weight: 25, item_status: "Yes" }, { bag_weight: 24.5, item_status: "No" }] };
    expect(toolCellAfterChange("Quality Inspection", no, "readings", 1, "item_status")?.sample_size).toBe(75.5);
    expect(toolCellAfterChange("Quality Inspection", { ...doc, reference_name: "" }, "readings", 0, "bag_weight")).toBeUndefined();
    expect(toolCellAfterChange("Stock Entry", doc, "readings", 0, "bag_weight")).toBeUndefined();
  });
});
