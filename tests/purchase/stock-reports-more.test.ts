import { describe, expect, it } from "vitest";
import {
  averageValuationRates, batchItemExpiryStatus, decimalTwo, batchWiseBalanceHistory, batchWiseBalanceRefusal, itemPrices, itemPriceStrings, itemShortage,
  itemVariantDetails, itemwiseRecommendedReorderLevel, lastPurchaseRates, periodLabel, periodRanges, reorderLevelRefusal,
  requestedItemsToBeTransferred, roundDown, serialCountWarehouseRefusal, stockAnalytics, stockQtyVsSerialNoCount, type FiscalYear,
} from "@/lib/purchase/stock/reports-stock-more";
import { STOCK_MORE_REPORTS } from "@/lib/purchase/stock/reports-stock-more-data";
import { PURCHASE_MODULES, PURCHASE_PATHS } from "@/lib/purchase/routes";

// The Stock workspace's other reports, ported from ERPNext 14.92.14 (final comparison, 30-11-2026; docs/16).

const FY: FiscalYear[] = [
  { name: "2025-2026", start: "2025-04-01", end: "2026-03-31" },
  { name: "2026-2027", start: "2026-04-01", end: "2027-03-31" },
];

describe("the registry", () => {
  it("gives every report a page and a sidebar row on its old card", () => {
    const stock = PURCHASE_MODULES.find((m) => m.key === "stock")!;
    for (const r of STOCK_MORE_REPORTS) {
      const path = PURCHASE_PATHS[r.key];
      expect(path, r.key).toMatch(/^\/purchase\/reports\//);
      const card = stock.groups.find((g) => g.label === r.card)!;
      expect(card.rows.map((x) => x.href), r.title).toContain(path);
      expect(card.rows.find((x) => x.href === path)!.label).toBe(r.title);
    }
  });

  it("starts each report on the old filters' defaults", () => {
    const today = "2026-11-30";
    const byKey = Object.fromEntries(STOCK_MORE_REPORTS.map((r) => [r.key, r.defaults(today)]));
    expect(byKey.stockAnalytics).toMatchObject({ from_date: "2026-04-01", to_date: "2027-03-31", value_quantity: "Value", range: "Monthly" });
    expect(byKey.batchWiseBalanceHistory).toMatchObject({ from_date: "2026-04-01", to_date: today });
    expect(byKey.itemPricesReport).toEqual({ items: "Enabled Items only" });
  });
});

describe("Item Shortage Report", () => {
  const bin = (warehouse: string, itemCode: string, projectedQty: number, extra = {}) => ({
    warehouse, itemCode, projectedQty, actualQty: 0, orderedQty: 0, plannedQty: 0, reservedQty: 0, reservedQtyForProduction: 0, company: "C", itemName: null,
    description: null, itemDisabled: false, ...extra,
  });
  it("lists enabled items short in a warehouse, most short first", () => {
    const rows = itemShortage([bin("W1", "A", -2), bin("W1", "B", 5), bin("W2", "C", -9), bin("W1", "D", -9, { itemDisabled: true }), bin("W1", "E", -1, { company: "X" })], { company: "C" });
    expect(rows.map((r) => r.itemCode)).toEqual(["C", "A"]);
    expect(itemShortage([bin("W1", "A", -2), bin("W2", "C", -9)], { company: "C", warehouses: ["W1"] }).map((r) => r.itemCode)).toEqual(["A"]);
  });
});

describe("Stock Qty vs Serial No Count", () => {
  it("counts serial numbers against the Bin, and refuses another company's warehouse", () => {
    expect(stockQtyVsSerialNoCount([{ itemCode: "S", itemName: "Slab" }, { itemCode: "T", itemName: "Tile" }], new Map([["S", 5]]), new Map([["S", 3], ["T", 2]]))).toEqual([
      { itemCode: "S", itemName: "Slab", total: 5, stockQty: 3, difference: 2 },
      { itemCode: "T", itemName: "Tile", total: 0, stockQty: 2, difference: -2 },
    ]);
    expect(serialCountWarehouseRefusal("Stores - PP", "Pacific Engineered Surfaces Private Limited", "Pacific Polska")).toBe(
      "Warehouse: Stores - PP does not belong to Pacific Engineered Surfaces Private Limited",
    );
  });
});

describe("Batch-Wise Balance History", () => {
  const items = new Map([["RM", { itemName: "Resin", description: "d", stockUom: "Kg" }]]);
  it("splits opening, in and out by the dates, keeps the balance, and leaves out rows with nothing", () => {
    const rows = batchWiseBalanceHistory(
      [
        { itemCode: "RM", warehouse: "Stores", batchNo: "B2", postingDate: "2026-03-01", actualQty: 10 },
        { itemCode: "RM", warehouse: "Stores", batchNo: "B2", postingDate: "2026-05-01", actualQty: -4.0004 },
        { itemCode: "RM", warehouse: "Stores", batchNo: "B1", postingDate: "2026-05-02", actualQty: 3 },
        { itemCode: "RM", warehouse: "Mixer", batchNo: "B9", postingDate: "2026-12-05", actualQty: 0 },
      ],
      items,
      { fromDate: "2026-04-01", toDate: "2026-11-30" },
    );
    expect(rows.map((r) => [r.warehouse, r.batch, r.openingQty, r.inQty, r.outQty, r.balQty])).toEqual([
      ["Stores", "B1", 0, 3, 0, 3],
      ["Stores", "B2", 10, 0, 4, 6],
    ]);
    expect(rows[0].uom).toBe("Kg");
  });
  it("asks for an item, a warehouse or a type on a ledger past 10,000 entries", () => {
    expect(batchWiseBalanceRefusal({ fromDate: "2026-04-01", toDate: "2026-11-30" }, 26_061)).toMatch(/^Please select either the Item/);
    expect(batchWiseBalanceRefusal({ fromDate: "2026-04-01", toDate: "2026-11-30", itemCode: "RM" }, 26_061)).toBeNull();
    expect(batchWiseBalanceRefusal({ fromDate: "2026-12-01", toDate: "2026-11-30", itemCode: "RM" }, 1)).toBe("From Date must be before To Date");
  });
});

describe("Batch Item Expiry Status", () => {
  it("lists enabled batches with stock made between the dates, the days to expiry never below 0", () => {
    const b = (name: string, created: string, extra = {}) => ({ name, created, createdAt: `${created} 10:00:00`, expiryDate: null, item: "RM", itemName: "Resin", stockUom: "Kg", batchQty: 1, disabled: false, ...extra });
    const rows = batchItemExpiryStatus(
      [b("B3", "2026-06-01", { expiryDate: "2026-12-10" }), b("B1", "2026-05-01", { expiryDate: "2026-01-01" }), b("B0", "2026-05-02", { batchQty: 0 }), b("B4", "2026-05-03", { disabled: true }), b("B5", "2025-01-01")],
      { fromDate: "2026-04-01", toDate: "2026-11-30" },
      "2026-11-30",
    );
    expect(rows.map((r) => [r.batch, r.expiryInDays])).toEqual([["B1", 0], ["B3", 10]]);
  });
});

describe("Item Prices", () => {
  it("writes each price as '<currency> <rate> - <list>', joined, buying apart from selling", () => {
    const m = itemPriceStrings([
      { itemCode: "A", buying: true, currency: "₹", rate: 100, priceList: "Standard Buying" },
      { itemCode: "A", buying: true, currency: "€", rate: 12.345, priceList: "Euro" },
      { itemCode: "A", buying: false, currency: "₹", rate: 150.5, priceList: "Standard Selling" },
    ]);
    expect(m.get("A")).toEqual({ Buying: "₹ 100.00 - Standard Buying, € 12.34 - Euro", Selling: "₹ 150.50 - Standard Selling" });
  });
  it("rounds the stored decimal to two places half to even, as round(Decimal, 2)", () => {
    expect(["0.125", "0.135", "2.5", "12.345", "-1.005", "0.004999999"].map((x) => decimalTwo(Number(x)))).toEqual(["0.12", "0.14", "2.50", "12.34", "-1.00", "0.00"]);
  });
  it("takes the latest PO or receipt rate, and the Bins' weighted valuation rate", () => {
    const last = lastPurchaseRates([
      { itemCode: "A", postingDate: "2026-05-01", baseRate: 10, seq: 0 },
      { itemCode: "A", postingDate: "2026-06-01", baseRate: 12, seq: 1 },
      { itemCode: "A", postingDate: "2026-04-01", baseRate: 9, seq: 2 },
    ]);
    expect(last.get("A")).toBe(12);
    expect(averageValuationRates([{ itemCode: "A", actualQty: 1, valuationRate: 10 }, { itemCode: "A", actualQty: 3, valuationRate: 20 }, { itemCode: "A", actualQty: -5, valuationRate: 99 }]).get("A")).toBe(17.5);
  });
  it("lists enabled items in code order with the rates to 3 places", () => {
    const item = (code: string, disabled = false) => ({ code, itemName: code, itemGroup: null, brand: null, description: null, stockUom: "Nos", disabled });
    const rows = itemPrices([item("b"), item("A"), item("c", true)], { items: "Enabled Items only" }, { lastPurchase: new Map([["A", 1.23456]]), valuation: new Map(), prices: new Map() });
    expect(rows.map((r) => [r.item, r.lastPurchaseRate])).toEqual([["A", 1.235], ["b", 0]]);
  });
});

describe("Itemwise Recommended Reorder Level", () => {
  it("is outgoing per day × lead time + safety stock", () => {
    const [r] = itemwiseRecommendedReorderLevel(
      [{ code: "A", itemName: "A", itemGroup: null, brand: null, description: null, safetyStock: 5, leadTimeDays: 10 }],
      new Map([["A", 20]]), new Map([["A", 10]]),
      { fromDate: "2026-11-01", toDate: "2026-11-30" },
    );
    expect([r.totalOutgoing, r.avgDailyOutgoing, r.reorderLevel]).toEqual([30, 1, 15]);
    expect(reorderLevelRefusal("2026-12-01", "2026-11-01")).toBe("'From Date' must be after 'To Date'");
  });
});

describe("Item Variant Details", () => {
  it("gives each variant its attribute values, stock and average prices", () => {
    const rows = itemVariantDetails(["T-BL"], new Map([["T-BL", new Map([["Colour", "Black"]])]]), ["Colour"], new Map([["T-BL", { actual: 3, planned: 1 }]]), new Map([["T-BL", 50]]), new Map());
    expect(rows).toEqual([{ variantName: "T-BL", attr_colour: "Black", openOrders: 0, currentStock: 3, inProduction: 1, avgBuyingPriceListRate: 50, avgSellingPriceListRate: 0 }]);
  });
});

describe("Stock Analytics", () => {
  it("cuts the dates into periods as get_period_date_ranges did, and names them", () => {
    expect(periodRanges("2026-04-15", "2026-06-20", "Monthly", FY)).toEqual([["2026-04-01", "2026-04-30"], ["2026-05-01", "2026-05-31"], ["2026-06-01", "2026-06-20"]]);
    expect(periodRanges("2026-04-01", "2027-03-31", "Quarterly", FY).length).toBe(4);
    expect(roundDown("2026-11-30", "Weekly", FY)).toBe("2026-11-29");
    expect(roundDown("2026-11-30", "Yearly", FY)).toBe("2026-04-01");
    expect(periodLabel("2026-11-30", "Monthly", FY)).toBe("Nov 2026");
    expect(periodLabel("2026-11-30", "Quarterly", FY)).toBe("Quarter 4 2026");
    expect(periodLabel("2026-11-30", "Weekly", FY)).toBe("Week 49 2026");
    expect(periodLabel("2026-11-30", "Yearly", FY)).toBe("2026-2027");
    expect(periodRanges("2026-01-01", "2027-12-31", "Weekly", FY).length).toBe(52);
  });

  it("carries each item's balance through the periods; a reconciliation sets the quantity; a period not begun is blank", () => {
    const e = (postingDate: string, actualQty: number, extra = {}) => ({ itemCode: "A", warehouse: "W", postingDate, actualQty, qtyAfterTransaction: 0, stockValueDifference: actualQty * 10, voucherType: "Purchase Receipt", batchNo: null, ...extra });
    const items = [{ name: "A", itemName: "A", itemGroup: null, brand: null, stockUom: "Nos" }, { name: "B", itemName: "B", itemGroup: null, brand: null, stockUom: "Nos" }];
    const { columns, rows } = stockAnalytics(
      [e("2026-03-10", 5), e("2026-04-02", 3), e("2026-06-05", 0, { voucherType: "Stock Reconciliation", qtyAfterTransaction: 2 })],
      items,
      { fromDate: "2026-04-01", toDate: "2026-07-31", range: "Monthly", valueQuantity: "Quantity" },
      FY,
      "2026-06-15",
    );
    expect(columns.map((c) => c.label)).toEqual(["Apr 2026", "May 2026", "Jun 2026", "Jul 2026"]);
    expect(columns.map((c) => rows[0][c.key])).toEqual([8, 8, 2, null]);
    expect(columns.map((c) => rows[1][c.key])).toEqual([0, 0, 0, null]);
  });
});

describe("Requested Items To Be Transferred", () => {
  it("lists submitted transfer and issue requests still to move, oldest first", () => {
    const r = (materialRequest: string, date: string, extra = {}) => ({ materialRequest, date, type: "Material Transfer", docStatus: 1, status: "Pending", itemCode: "A", qty: 10, orderedQty: 4, itemName: null, description: null, company: null, ...extra });
    const rows = requestedItemsToBeTransferred([r("MR-2", "2026-05-02"), r("MR-1", "2026-05-01"), r("MR-3", "2026-05-03", { type: "Purchase" }), r("MR-4", "2026-05-04", { status: "Stopped" }), r("MR-5", "2026-05-05", { orderedQty: 10 })]);
    expect(rows.map((x) => [x.materialRequest, x.qtyToTransfer])).toEqual([["MR-1", 6], ["MR-2", 6]]);
  });
});
