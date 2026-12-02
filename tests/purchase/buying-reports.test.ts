// The Buying workspace's reports and pages (the final Buying audit, 30-11-2026; docs/purchase/16 §1, §8): the report
// engines worked by hand on small cases, the old site's periods and fiscal years, and the workspace's cards and gates.
// tests/purchase/buying-reports-db.test.ts runs the same engines on the whole backup against the old queries.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { purchaseCan } from "@/lib/purchase/access";
import { BUYING_SETTINGS_HERE, buyingSettingsDoc, OLD_BUYING_SETTINGS } from "@/lib/purchase/buying-settings";
import { BUYING_SHORTCUTS, BUYING_WORKSPACE } from "@/lib/purchase/buying/catalog";
import { addMonths, choice, dmy, monthEnd, monthStart, multi } from "@/lib/purchase/buying/report-params";
import {
  analyticsPeriod, analyticsPeriodEnds, fiscalYearNamed, fiscalYearNames, fiscalYearOf, flt, periodDateRanges, procurementTracker, purchaseAnalytics,
  purchaseOrderAnalysis, requestedItemsToOrderAndReceive, supplierAddressesAndContacts, supplierWiseSalesAnalytics, topTrendsRows, treeOrder, trends, trendsChart,
  type PoAnalysisInput, type TrendsLine,
} from "@/lib/purchase/buying/reports";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import { MASTER_SCREENS, printScreenBySegment, screenBySegment } from "@/lib/purchase/doc/screens";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

describe("dates, periods and fiscal years as the old site had them", () => {
  it("fiscal years run April to March (tabFiscal Year 2023-2024 … 2026-2027)", () => {
    expect(fiscalYearOf("2026-11-30")).toEqual({ name: "2026-2027", start: "2026-04-01", end: "2027-03-31" });
    expect(fiscalYearOf("2026-03-31").name).toBe("2025-2026");
    expect(fiscalYearNamed("2024-2025")).toEqual({ name: "2024-2025", start: "2024-04-01", end: "2025-03-31" });
    expect(fiscalYearNamed("2024-2026")).toBeNull();
    expect(fiscalYearNames("2026-11-30")).toEqual(["2023-2024", "2024-2025", "2025-2026", "2026-2027"]);
  });

  it("splits a fiscal year into the trends' periods (get_period_date_ranges)", () => {
    const fy = fiscalYearNamed("2025-2026")!;
    const months = periodDateRanges("Monthly", fy);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual(["2025-04-01", "2025-04-30"]);
    expect(months[10]).toEqual(["2026-02-01", "2026-02-28"]);
    expect(periodDateRanges("Quarterly", fy)).toEqual([["2025-04-01", "2025-06-30"], ["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"]]);
    expect(periodDateRanges("Half-Yearly", fy)).toEqual([["2025-04-01", "2025-09-30"], ["2025-10-01", "2026-03-31"]]);
    expect(periodDateRanges("Yearly", fy)).toEqual([["2025-04-01", "2026-03-31"]]);
  });

  it("names Purchase Analytics' periods as sales_analytics.get_period did", () => {
    expect(analyticsPeriod("2025-11-14", "Monthly")).toBe("Nov 2025");
    expect(analyticsPeriod("2025-11-14", "Quarterly")).toBe("Quarter 4 2025");
    expect(analyticsPeriod("2025-11-14", "Yearly")).toBe("2025-2026");
    expect(analyticsPeriod("2025-12-29", "Weekly")).toBe("Week 1 2025");
    expect(analyticsPeriod("2025-01-01", "Weekly")).toBe("Week 1 2025");
    expect(analyticsPeriodEnds("2025-04-15", "2025-07-10", "Monthly")).toEqual(["2025-04-30", "2025-05-31", "2025-06-30", "2025-07-10"]);
    expect(analyticsPeriodEnds("2025-04-01", "2026-03-31", "Quarterly")).toHaveLength(4);
    expect(analyticsPeriodEnds("2025-11-12", "2025-11-30", "Weekly")[0]).toBe("2025-11-16");
  });

  it("reads the report filters from the address", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(monthStart("2026-11-30")).toBe("2026-11-01");
    expect(monthEnd("2024-02-10")).toBe("2024-02-29");
    expect(choice("Quarterly", ["Monthly", "Quarterly"] as const)).toBe("Quarterly");
    expect(choice("Weekly", ["Monthly", "Quarterly"] as const)).toBe("Monthly");
    expect(multi("To Bill,Nope,Completed", ["To Bill", "Completed"] as const)).toEqual(["To Bill", "Completed"]);
    expect(dmy("2026-11-30")).toBe("30-11-2026");
    expect(flt(2.675, 2)).toBe(2.68);
    expect(flt(-2.5, 0)).toBe(-3);
  });
});

const line = (o: Partial<PoAnalysisInput>): PoAnalysisInput => ({
  name: "r", date: "2026-11-01", requiredDate: "2026-11-10", project: null, purchaseOrder: "PO-1", status: "To Receive and Bill", supplier: "S",
  itemCode: "I", qty: 10, receivedQty: 4, billedQty: 0, amount: 1000, billedAmount: 0, receivedQtyAmount: 400, warehouse: null, company: "C", ...o,
});

describe("Purchase Order Analysis", () => {
  it("works each line's pending figures and the donut", () => {
    const { rows, chart } = purchaseOrderAnalysis([line({ name: "a", billedAmount: 300 }), line({ name: "b", qty: 5, receivedQty: 5, amount: 500, billedAmount: 500 })], { groupByPo: false });
    expect(rows.map((r) => [r.pendingQty, r.pendingAmount, r.qtyToBill])).toEqual([[6, 700, 10], [0, 0, 5]]);
    expect(chart).toEqual({ labels: ["Amount to Bill", "Billed Amount"], values: [700, 800] });
  });

  it("groups by PO: sums, the earliest Required By", () => {
    const { rows } = purchaseOrderAnalysis([line({ name: "a", requiredDate: "2026-11-20" }), line({ name: "b", requiredDate: "2026-11-05" }), line({ name: "c", purchaseOrder: "PO-2" })], { groupByPo: true });
    expect(rows.map((r) => [r.purchaseOrder, r.qty, r.amount, r.requiredDate])).toEqual([["PO-1", 20, 2000, "2026-11-05"], ["PO-2", 10, 1000, "2026-11-10"]]);
  });

  it("answers nothing for no lines", () => {
    expect(purchaseOrderAnalysis([], { groupByPo: false })).toEqual({ rows: [], chart: null });
  });
});

describe("Requested Items to Order and Receive", () => {
  const mr = (o: object) => ({ materialRequest: "MR-1", date: "2026-11-01", requiredDate: "2026-11-09", itemCode: "I", itemName: "I", description: null, uom: "Nos", stockUom: "Nos", qty: 5, stockQty: 5, orderedQty: 2, receivedQty: 1, company: "C", ...o });
  it("sums one item's rows of one request, then works Qty to Order and to Receive", () => {
    const { rows, chart } = requestedItemsToOrderAndReceive([mr({}), mr({ qty: 3, stockQty: 3, orderedQty: 3, receivedQty: 0 }), mr({ itemCode: "J" })], { groupByMr: false });
    expect(rows.map((r) => [r.itemCode, r.stockQty, r.qtyToOrder, r.qtyToReceive])).toEqual([["I", 8, 3, 7], ["J", 5, 3, 4]]);
    expect(chart!.labels).toEqual(["I", "J"]);
    expect(chart!.datasets.map((d) => d.name)).toEqual(["Qty to Order", "Ordered Qty", "Received Qty", "Qty to Receive"]);
  });
  it("groups by request", () => {
    const { rows } = requestedItemsToOrderAndReceive([mr({}), mr({ itemCode: "J", requiredDate: "2026-11-02" })], { groupByMr: true });
    expect(rows).toHaveLength(1);
    expect([rows[0].qty, rows[0].qtyToOrder, rows[0].requiredDate]).toEqual([10, 6, "2026-11-02"]);
  });
});

describe("Procurement Tracker", () => {
  it("lists the request rows nothing was ordered for, then each PO row with its request and receipt", () => {
    const mrRows = [
      { name: "mri1", parent: "MR-1", transactionDate: "2026-10-01", perOrdered: 0, owner: "a@x", amount: 50, qty: 5, itemCode: "I", uom: "Nos", status: "Pending", project: null, costCenter: null },
      { name: "mri2", parent: "MR-2", transactionDate: "2026-10-02", perOrdered: 100, owner: "a@x", amount: 70, qty: 7, itemCode: "J", uom: "Nos", status: "Ordered", project: null, costCenter: null },
    ];
    const poRows = [
      { name: "poi1", parent: "PO-1", costCenter: "Main", project: null, warehouse: "Stores", materialRequest: "MR-2", materialRequestItem: "mri2", itemCode: "J", stockUom: "Nos", qty: 7, amount: 700, baseAmount: 700, scheduleDate: "2026-10-10", transactionDate: "2026-10-03", supplier: "S", status: "To Bill", owner: "b@x" },
      { name: "poi2", parent: "PO-2", costCenter: null, project: null, warehouse: null, materialRequest: null, materialRequestItem: null, itemCode: "K", stockUom: "Nos", qty: 1, amount: 9, baseAmount: 9, scheduleDate: null, transactionDate: "2026-10-04", supplier: "T", status: "To Receive and Bill", owner: "b@x" },
    ];
    const rows = procurementTracker(mrRows, poRows, new Map([["poi1", "2026-10-09"]]));
    expect(rows.map((r) => [r.materialRequestNo, r.purchaseOrder, r.estimatedCost, r.actualCost, r.materialRequestDate, r.actualDeliveryDate])).toEqual([
      ["MR-1", null, 50, 0, "2026-10-01", null],
      ["MR-2", "PO-1", 70, 700, "2026-10-02", "2026-10-09"],
      [null, "PO-2", 0, 9, null, null],
    ]);
  });
});

const tl = (o: Partial<TrendsLine>): TrendsLine => ({ date: "2025-04-10", itemCode: "A", itemName: "Alpha", itemGroup: "G", supplier: "S1", supplierGroup: "SG", project: null, stockQty: 1, baseNetAmount: 100, ...o });

describe("Purchase Order / Receipt Trends", () => {
  const fy = fiscalYearNamed("2025-2026")!;
  it("draws the old columns and each based-on row's periods, a period with no line left empty", () => {
    const r = trends([tl({}), tl({ date: "2025-05-02", stockQty: 2, baseNetAmount: 50 }), tl({ itemCode: "b", itemName: "Beta" }), tl({ date: "2024-12-01" })], { basedOn: "Item", groupBy: "", period: "Quarterly", fiscalYear: fy });
    expect(r.columns.map((c) => c.label)).toEqual([
      "Item", "Item Name", "Apr-Jun (Qty)", "Apr-Jun (Amt)", "Jul-Sep (Qty)", "Jul-Sep (Amt)", "Oct-Dec (Qty)", "Oct-Dec (Amt)", "Jan-Mar (Qty)", "Jan-Mar (Amt)", "Total(Qty)", "Total(Amt)",
    ]);
    expect(r.rows.map((x) => [x.item, x.p0_qty, x.p0_amt, x.p1_qty, x.total_qty, x.total_amt])).toEqual([["A", 3, 150, null, 3, 150], ["b", 1, 100, null, 1, 100]]);
    expect(trendsChart(r.columns, r.rows, "")).toEqual({ labels: ["Apr-Jun", "Jul-Sep", "Oct-Dec", "Jan-Mar"], values: [250, 0, 0, 0] });
  });

  it("follows each based-on row with its group-by rows (their based-on cells blank)", () => {
    const r = trends([tl({ supplier: "S2" }), tl({ supplier: "S1", baseNetAmount: 10 }), tl({ itemCode: "B", itemName: "Beta" })], { basedOn: "Item", groupBy: "Supplier", period: "Yearly", fiscalYear: fy });
    expect(r.columns.map((c) => c.label)).toEqual(["Item", "Item Name", "Supplier", "2025-2026 (Qty)", "2025-2026 (Amt)", "Total(Qty)", "Total(Amt)"]);
    expect(r.rows.map((x) => [x.item, x.group_by, x.total_amt])).toEqual([["A", "", 110], ["", "S1", 10], ["", "S2", 100], ["B", "", 100], ["", "S1", 100]]);
    expect(trendsChart(r.columns, r.rows, "Supplier").values).toEqual([210]);
    expect(topTrendsRows(r.rows, r.columns, "Supplier")).toEqual({ labels: ["A", "B"], values: [110, 100] });
    expect(() => trends([], { basedOn: "Item", groupBy: "Item", period: "Monthly", fiscalYear: fy })).toThrow("'Based On' and 'Group By' can not be same");
  });

  it("leaves out lines with no project when based on Project", () => {
    const r = trends([tl({ project: "P1" }), tl({})], { basedOn: "Project", groupBy: "", period: "Yearly", fiscalYear: fy });
    expect(r.rows.map((x) => [x.project, x.total_qty])).toEqual([["P1", 1]]);
  });
});

describe("Purchase Analytics", () => {
  it("one row per supplier, its months and total", () => {
    const { periods, rows } = purchaseAnalytics(
      [{ entity: "S1", entityName: "One", value: 10, date: "2025-04-03" }, { entity: "S1", value: 5, date: "2025-05-03" }, { entity: "S2", entityName: "Two", value: 1, date: "2025-05-09" }],
      { tree: "Supplier", range: "Monthly", from: "2025-04-01", to: "2025-05-31" },
    );
    expect(periods).toEqual(["Apr 2025", "May 2025"]);
    expect(rows).toEqual([{ entity: "S1", entityName: "One", values: [10, 5], total: 15 }, { entity: "S2", entityName: "Two", values: [0, 1], total: 1 }]);
  });

  it("a group tree: every group, its children's sums added up to the root", () => {
    const groups = treeOrder([{ name: "All", parent: null }, { name: "Raw", parent: "All" }, { name: "Pack", parent: "All" }]);
    expect(groups.map((g) => g.name)).toEqual(["All", "Pack", "Raw"]);
    const { rows } = purchaseAnalytics([{ entity: "Raw", value: 3, date: "2025-04-03" }, { entity: "Pack", value: 2, date: "2025-04-04" }], { tree: "Supplier Group", range: "Monthly", from: "2025-04-01", to: "2025-04-30", groups });
    expect(rows.map((r) => [r.entity, r.indent, r.total])).toEqual([["All", 0, 5], ["Pack", 1, 2], ["Raw", 1, 3]]);
  });

  it("orders a tree by the old lft when every group has one", () => {
    expect(treeOrder([{ name: "B", parent: "R", lft: 4 }, { name: "R", parent: null, lft: 1 }, { name: "A", parent: "R", lft: 2 }]).map((n) => n.name)).toEqual(["R", "A", "B"]);
  });
});

describe("Supplier-Wise Sales Analytics", () => {
  it("adds what went out of each received item (transfers left out), deliveries apart, suppliers in name order", () => {
    const rows = supplierWiseSalesAnalytics(
      new Map([["I", ["Zed", "Acme", "Zed"]], ["J", ["Acme"]]]),
      [
        { itemCode: "I", itemName: "I", description: null, stockUom: "Kg", actualQty: -5, stockValueDifference: -50, voucherNo: "SE-1", voucherType: "Stock Entry" },
        { itemCode: "I", itemName: "I", description: null, stockUom: "Kg", actualQty: -2, stockValueDifference: -20, voucherNo: "DN-1", voucherType: "Delivery Note" },
        { itemCode: "I", itemName: "I", description: null, stockUom: "Kg", actualQty: -9, stockValueDifference: -90, voucherNo: "SE-T", voucherType: "Stock Entry" },
        { itemCode: "J", itemName: "J", description: null, stockUom: "Kg", actualQty: -9, stockValueDifference: -90, voucherNo: "SE-T", voucherType: "Stock Entry" },
      ],
      new Set(["SE-T"]),
      null,
    );
    expect(rows).toEqual([{ itemCode: "I", itemName: "I", description: null, stockUom: "Kg", consumedQty: 5, consumedAmount: 50, deliveredQty: 2, deliveredAmount: 20, totalQty: 7, totalAmount: 70, suppliers: "Acme,Zed" }]);
  });
});

describe("Supplier Addresses And Contacts", () => {
  it("puts each supplier's addresses and contacts side by side, one empty row for a supplier with neither", () => {
    const rows = supplierAddressesAndContacts(
      [{ name: "S1", supplierGroup: "Local" }, { name: "S2", supplierGroup: null }],
      [{ party: "S1", addressLine1: "A1", addressLine2: null, city: "Chennai", state: null, pincode: null, country: "India", isPrimaryAddress: true }],
      [
        { party: "S1", firstName: "Ann", lastName: null, phone: null, mobileNo: null, emailId: null, isPrimaryContact: true },
        { party: "S1", firstName: "Bob", lastName: null, phone: null, mobileNo: null, emailId: null, isPrimaryContact: false },
      ],
    );
    expect(rows.map((r) => [r.supplier, r.addressLine1, r.firstName])).toEqual([["S1", "A1", "Ann"], ["S1", null, "Bob"], ["S2", null, null]]);
  });
});

describe("the Buying workspace, its settings and its pages", () => {
  const known = new Set<string>(Object.values(PURCHASE_PATHS));

  it("has the old workspace's eight cards in order, every link either opening a known page or saying why not", () => {
    expect(BUYING_WORKSPACE.map((c) => c.label)).toEqual(["Buying", "Items & Pricing", "Settings", "Supplier", "Supplier Scorecard", "Key Reports", "Other Reports", "Regional"]);
    expect(BUYING_WORKSPACE.flatMap((c) => c.links).length).toBe(39);
    for (const l of BUYING_WORKSPACE.flatMap((c) => c.links)) {
      if (l.href) expect(known.has(l.href), l.label).toBe(true);
      else expect(l.why, l.label).toBeTruthy();
    }
    for (const s of BUYING_SHORTCUTS) expect(known.has(s.href), s.label).toBe(true);
  });

  it("opens each report page behind the gate its old roles gave (Purchase User: the buyers; Stock User alone: Stock)", () => {
    const reports = BUYING_WORKSPACE.flatMap((c) => c.links).filter((l) => l.type === "Report" && l.href);
    expect(reports.map((r) => r.label)).toEqual([
      "Purchase Analytics", "Purchase Order Analysis", "Supplier-Wise Sales Analytics", "Items to Order and Receive", "Purchase Order Trends", "Procurement Tracker",
      "Items To Be Requested", "Item-wise Purchase History", "Purchase Receipt Trends", "Material Requests for which Supplier Quotations are not created", "Supplier Addresses And Contacts",
    ]);
    for (const r of reports) {
      const page = r.label.endsWith("Trends") ? "src/components/purchase/buying/TrendsReport.tsx" : `src/app${r.href}/page.tsx`;
      expect(read(page), r.label).toContain(`purchasePageGate("${r.action}")`);
      expect(purchaseCan({ role: "PURCHASE" }, r.action!), r.label).toBe(r.action === "view");
    }
    for (const p of ["src/app/purchase/buying/page.tsx", "src/app/purchase/buying/dashboard/page.tsx", "src/app/purchase/buying-settings/page.tsx"]) expect(read(p)).toContain('purchasePageGate("view")');
  });

  it("Buying Settings: the old site's saved values, each with where it is followed", () => {
    const fields = LAYOUTS["Buying Settings"].fields.filter((f) => !["Tab Break", "Section Break", "Column Break"].includes(f.fieldtype)).map((f) => f.fieldname);
    expect(Object.keys(OLD_BUYING_SETTINGS).sort()).toEqual([...fields].sort());
    expect(BUYING_SETTINGS_HERE.map((h) => h.fieldname).sort()).toEqual([...fields].sort());
    // tabSingles, doctype Buying Settings, in the backup of 30-11-2026.
    expect(OLD_BUYING_SETTINGS).toMatchObject({ supp_master_name: "Supplier Name", buying_price_list: "Standard Buying", maintain_same_rate_action: "Stop", po_required: "No", pr_required: "No", maintain_same_rate: "1", allow_multiple_items: "1", disable_last_purchase_rate: "0", backflush_raw_materials_of_subcontract_based_on: "BOM" });
    expect(buyingSettingsDoc()).toMatchObject({ maintain_same_rate: 1, blanket_order_allowance: 0, buying_price_list: "Standard Buying" });
  });
});

describe("the Buying masters' Standard print (⋯ › Print)", () => {
  const SEGMENTS = ["addresses", "contacts", "tax-templates", "payment-terms-templates", "payment-terms", "terms"];
  it("finds each master's screen for the print view, behind the buyers' gate, and the Stock screens as before", () => {
    for (const seg of SEGMENTS) {
      const s = printScreenBySegment(seg)!;
      expect(MASTER_SCREENS).toContain(s);
      expect(s.gate).toBe("view");
      const page = read(`src/app/purchase/${seg}/[id]/print/page.tsx`);
      expect(page).toContain(`doctype: "${seg}"`);
    }
    expect(printScreenBySegment("material-requests")).toBe(screenBySegment("material-requests"));
    expect(printScreenBySegment("nothing")).toBeUndefined();
  });
  it("offers Print in the master's ⋯ menu, and prints its own rows", () => {
    expect(read("src/components/purchase/masters/MasterScreen.tsx")).toMatch(/PRINTABLE_MASTERS: ReadonlySet<MasterKey> = new Set\(\["addresses", "contacts", "taxTemplates", "paymentTermsTemplates", "paymentTerms", "terms"\]\)/);
    expect(read("src/lib/purchase/print/doc-print.ts")).toMatch(/if \(s\.store\.kind === "overlay"\) Object\.assign\(loaded\.doc, await masterChildren\(s\.doctype, loaded\.id\)\);/);
    for (const f of ["src/app/purchase/[doctype]/[id]/print/page.tsx", "src/app/api/purchase/doc-print/[doctype]/[id]/route.ts"]) expect(read(f)).toContain("printScreenBySegment as screenBySegment");
  });
});
