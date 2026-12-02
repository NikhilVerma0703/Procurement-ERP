// The Stock workspace's other reports (Key Reports, Other Reports, Serial No and Batch), ported from
// ERPNext 14.92.14's own report code (erpnext/stock/report/<name>/<name>.py) — the final comparison of
// 30-11-2026 (docs/purchase/16). Each takes the rows its query read (stock/reports-stock-more-data.ts)
// and gives the report's rows in its order. Pure.
//
// Sorting: where the old report sorted in Python (sorted(), dict order) the order is the characters'
// code points; where its query had ORDER BY, the old database's collation (stock/collation.ts).

import { flt } from "../calc/pymath";
import { oldDbCompare } from "./collation";

const py = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// --- Item Shortage Report -------------------------------------------------------------------------

export interface ShortageBin {
  warehouse: string;
  itemCode: string;
  actualQty: number;
  orderedQty: number;
  plannedQty: number;
  reservedQty: number;
  reservedQtyForProduction: number;
  projectedQty: number;
  company: string | null;
  itemName: string | null;
  description: string | null;
  itemDisabled: boolean;
}

/** item_shortage_report.py: Bins of enabled items with projected qty below zero, most short first. */
export function itemShortage(bins: readonly ShortageBin[], f: { company?: string | null; warehouses?: readonly string[] }): ShortageBin[] {
  return bins
    .filter((b) => !b.itemDisabled && b.projectedQty < 0 && (!f.company || b.company === f.company) && (!f.warehouses?.length || f.warehouses.includes(b.warehouse)))
    .map((b, i) => ({ b, i }))
    .sort((x, y) => x.b.projectedQty - y.b.projectedQty || x.i - y.i)
    .map((x) => x.b);
}

// --- Stock Qty vs Serial No Count -----------------------------------------------------------------

/** validate_warehouse's refusal, or null. */
export function serialCountWarehouseRefusal(warehouse: string, company: string, warehouseCompany: string | null | undefined): string | null {
  return warehouseCompany === company ? null : `Warehouse: ${warehouse} does not belong to ${company}`;
}

/** stock_qty_vs_serial_no_count.py: per item with serial numbers, Active / Expired serial nos in the warehouse vs its Bin. */
export function stockQtyVsSerialNoCount(
  items: readonly { itemCode: string; itemName: string }[],
  serialCount: ReadonlyMap<string, number>,
  binQty: ReadonlyMap<string, number>,
): { itemCode: string; itemName: string; total: number; stockQty: number; difference: number }[] {
  return items.map((i) => {
    const total = serialCount.get(i.itemCode) ?? 0;
    const stockQty = binQty.get(i.itemCode) || 0;
    return { itemCode: i.itemCode, itemName: i.itemName, total, stockQty, difference: total - stockQty };
  });
}

// --- Batch-Wise Balance History -------------------------------------------------------------------

export interface BatchSle {
  itemCode: string;
  warehouse: string;
  batchNo: string;
  /** YYYY-MM-DD */
  postingDate: string;
  /** Summed per voucher, batch, item and warehouse (the report's GROUP BY). */
  actualQty: number;
}

export interface BatchBalanceRow {
  item: string;
  itemName: string | null;
  description: string | null;
  warehouse: string;
  batch: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  balQty: number;
  uom: string | null;
}

/** batch_wise_balance_history.py: opening, in, out and balance per item, warehouse and batch (float precision 3). */
export function batchWiseBalanceHistory(
  entries: readonly BatchSle[],
  items: ReadonlyMap<string, { itemName: string | null; description: string | null; stockUom: string | null }>,
  f: { fromDate: string; toDate: string; item?: string | null },
): BatchBalanceRow[] {
  const p = 3;
  const map = new Map<string, Map<string, Map<string, { o: number; i: number; out: number; b: number }>>>();
  for (const d of entries) {
    if (!map.has(d.itemCode)) map.set(d.itemCode, new Map());
    const byWh = map.get(d.itemCode)!;
    if (!byWh.has(d.warehouse)) byWh.set(d.warehouse, new Map());
    const byBatch = byWh.get(d.warehouse)!;
    if (!byBatch.has(d.batchNo)) byBatch.set(d.batchNo, { o: 0, i: 0, out: 0, b: 0 });
    const q = byBatch.get(d.batchNo)!;
    if (d.postingDate < f.fromDate) q.o = flt(q.o, p) + flt(d.actualQty, p);
    else if (d.postingDate >= f.fromDate && d.postingDate <= f.toDate) {
      if (flt(d.actualQty) > 0) q.i = flt(q.i, p) + flt(d.actualQty, p);
      else q.out = flt(q.out, p) + Math.abs(flt(d.actualQty, p));
    }
    q.b = flt(q.b, p) + flt(d.actualQty, p);
  }
  const out: BatchBalanceRow[] = [];
  for (const item of [...map.keys()].sort(py)) {
    if (f.item && f.item !== item) continue;
    const byWh = map.get(item)!;
    for (const wh of [...byWh.keys()].sort(py)) {
      const byBatch = byWh.get(wh)!;
      for (const batch of [...byBatch.keys()].sort(py)) {
        const q = byBatch.get(batch)!;
        if (!(q.o || q.i || q.out || q.b)) continue;
        const it = items.get(item);
        out.push({
          item, itemName: it?.itemName ?? null, description: it?.description ?? null, warehouse: wh, batch,
          openingQty: flt(q.o, p), inQty: flt(q.i, p), outQty: flt(q.out, p), balQty: flt(q.b, p), uom: it?.stockUom ?? null,
        });
      }
    }
  }
  return out;
}

/** The report's refusals before it runs (execute). */
export function batchWiseBalanceRefusal(f: { fromDate: string; toDate: string; itemCode?: string | null; warehouse?: string | null; warehouseType?: string | null }, sleCount: number): string | null {
  if (sleCount > 10_000 && !f.itemCode && !f.warehouse && !f.warehouseType) return "Please select either the Item or Warehouse or Warehouse Type filter to generate the report.";
  if (f.fromDate > f.toDate) return "From Date must be before To Date";
  return null;
}

// --- Batch Item Expiry Status ---------------------------------------------------------------------

export interface ExpiryBatch {
  name: string;
  /** The batch's creation date (YYYY-MM-DD), as the report filters it. */
  created: string;
  createdAt: string;
  expiryDate: string | null;
  item: string;
  itemName: string | null;
  stockUom: string | null;
  batchQty: number;
  disabled: boolean;
}

const dayNumber = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000;

/** batch_item_expiry_status.py: enabled batches with stock, made between the dates, in creation order; days to expiry (never below 0). */
export function batchItemExpiryStatus(batches: readonly ExpiryBatch[], f: { fromDate: string; toDate: string; item?: string | null }, today: string) {
  return batches
    .filter((b) => !b.disabled && b.batchQty > 0 && b.created >= f.fromDate && b.created <= f.toDate && (!f.item || b.item === f.item))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .map((b) => ({
      item: b.item, itemName: b.itemName, batch: b.name, stockUom: b.stockUom, quantity: b.batchQty, expiresOn: b.expiryDate,
      expiryInDays: b.expiryDate ? Math.max(dayNumber(b.expiryDate) - dayNumber(today), 0) : null,
    }));
}

// --- Item Prices ----------------------------------------------------------------------------------

export interface PriceForItem {
  itemCode: string;
  buying: boolean;
  /** The price list's currency symbol, else the price's currency. */
  currency: string;
  rate: number;
  priceList: string;
}

/**
 * Python's round(Decimal, 2) printed: the rate is the database's decimal(21, 9), so its nine stored places are
 * rounded to two, half to even ("12.345" → "12.34"), not the float nearest to it.
 */
export function decimalTwo(x: number): string {
  const neg = x < 0;
  const [whole, frac] = Math.abs(x).toFixed(9).split(".");
  let cents = BigInt(whole) * 100n + BigInt(frac.slice(0, 2));
  const rest = frac.slice(2);
  const half = "5".padEnd(rest.length, "0");
  if (rest > half || (rest === half && cents % 2n === 1n)) cents += 1n;
  const t = cents.toString().padStart(3, "0");
  return `${neg && cents !== 0n ? "-" : ""}${t.slice(0, -2)}.${t.slice(-2)}`;
}
const two = decimalTwo;

/** get_price_list: each item's "<currency> <rate> - <price list>" strings, buying and selling apart, joined by ", ". */
export function itemPriceStrings(prices: readonly PriceForItem[]): Map<string, { Buying?: string; Selling?: string }> {
  const lists = new Map<string, { Buying: string[]; Selling: string[] }>();
  for (const d of prices) {
    if (!lists.has(d.itemCode)) lists.set(d.itemCode, { Buying: [], Selling: [] });
    lists.get(d.itemCode)![d.buying ? "Buying" : "Selling"].push(`${d.currency} ${two(d.rate)} - ${d.priceList}`);
  }
  const out = new Map<string, { Buying?: string; Selling?: string }>();
  for (const [item, l] of lists) out.set(item, { ...(l.Buying.length ? { Buying: l.Buying.join(", ") } : {}), ...(l.Selling.length ? { Selling: l.Selling.join(", ") } : {}) });
  return out;
}

/**
 * get_last_purchase_rate: submitted POs (by transaction date) and receipts (by posting date) in one list
 * ordered by item and date; the last one read for an item wins (ties keep the union's order: POs first).
 */
export function lastPurchaseRates(rows: readonly { itemCode: string; postingDate: string; baseRate: number; seq: number }[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => oldDbCompare(a.itemCode, b.itemCode) || (a.postingDate < b.postingDate ? -1 : a.postingDate > b.postingDate ? 1 : 0) || a.seq - b.seq);
  const out = new Map<string, number>();
  for (const r of sorted) out.set(r.itemCode, r.baseRate);
  return out;
}

export interface ItemForPrices {
  code: string;
  itemName: string;
  itemGroup: string | null;
  brand: string | null;
  description: string | null;
  stockUom: string;
  disabled: boolean;
}

/** item_prices.py: every item (enabled only by default) in code order, its last purchase and valuation rates and price lists. */
export function itemPrices(
  items: readonly ItemForPrices[],
  f: { items: "Enabled Items only" | "Disabled Items only" | "All Items" },
  maps: { lastPurchase: ReadonlyMap<string, number>; valuation: ReadonlyMap<string, number>; prices: ReadonlyMap<string, { Buying?: string; Selling?: string }> },
) {
  // get_currency_precision(): System Settings' currency precision, 3 on the old site.
  const p = 3;
  return items
    .filter((i) => (f.items === "Enabled Items only" ? !i.disabled : f.items === "Disabled Items only" ? i.disabled : true))
    .map((i) => i)
    .sort((a, b) => py(a.code, b.code))
    .map((i) => ({
      item: i.code, itemName: i.itemName, itemGroup: i.itemGroup, brand: i.brand, description: i.description, uom: i.stockUom,
      lastPurchaseRate: flt(maps.lastPurchase.get(i.code) ?? 0, p), valuationRate: flt(maps.valuation.get(i.code) ?? 0, p),
      salesPriceList: maps.prices.get(i.code)?.Selling ?? null, purchasePriceList: maps.prices.get(i.code)?.Buying ?? null,
      // BOM Rate: no BOM is held here (none on the old site's items).
      bomRate: 0,
    }));
}

/** get_valuation_rate: Σ(actual × valuation rate) / Σ actual over the item's Bins holding stock. */
export function averageValuationRates(bins: readonly { itemCode: string; actualQty: number; valuationRate: number }[]): Map<string, number> {
  const acc = new Map<string, { v: number; q: number }>();
  for (const b of bins) {
    if (!(b.actualQty > 0)) continue;
    const a = acc.get(b.itemCode) ?? { v: 0, q: 0 };
    a.v += b.actualQty * b.valuationRate;
    a.q += b.actualQty;
    acc.set(b.itemCode, a);
  }
  return new Map([...acc].map(([k, a]) => [k, a.v / a.q]));
}

// --- Itemwise Recommended Reorder Level -----------------------------------------------------------

/** The report's refusal: the dates the wrong way round. */
export function reorderLevelRefusal(fromDate: string, toDate: string): string | null {
  return dayNumber(toDate) - dayNumber(fromDate) + 1 <= 0 ? "'From Date' must be after 'To Date'" : null;
}

/** itemwise_recommended_reorder_level.py: (consumed + delivered) / days × lead time + safety stock. */
export function itemwiseRecommendedReorderLevel(
  items: readonly { code: string; itemName: string; itemGroup: string | null; brand: string | null; description: string | null; safetyStock: number; leadTimeDays: number }[],
  consumed: ReadonlyMap<string, number>,
  delivered: ReadonlyMap<string, number>,
  f: { fromDate: string; toDate: string },
) {
  const diff = dayNumber(f.toDate) - dayNumber(f.fromDate) + 1;
  return items.map((i) => {
    const c = consumed.get(i.code) ?? 0;
    const d = delivered.get(i.code) ?? 0;
    const total = flt(c) + flt(d);
    // System Settings' float precision on the old site: 3.
    const avg = flt(total / diff, 3);
    return {
      item: i.code, itemName: i.itemName, itemGroup: i.itemGroup, brand: i.brand, description: i.description, safetyStock: i.safetyStock,
      leadTimeDays: i.leadTimeDays, consumed: c, delivered: d, totalOutgoing: total, avgDailyOutgoing: avg, reorderLevel: avg * flt(i.leadTimeDays) + flt(i.safetyStock),
    };
  });
}

// --- Item Variant Details -------------------------------------------------------------------------

/** frappe.scrub: lower case, spaces and dashes to underscores. */
export const scrub = (s: string) => s.toLowerCase().replace(/[ -]/g, "_");

/** item_variant_details.py: each enabled variant of the template, its attribute values, prices and stock. */
export function itemVariantDetails(
  variants: readonly string[],
  attributes: ReadonlyMap<string, ReadonlyMap<string, string>>,
  attributeList: readonly string[],
  stock: ReadonlyMap<string, { actual: number; planned: number }>,
  buying: ReadonlyMap<string, number>,
  selling: ReadonlyMap<string, number>,
): Record<string, unknown>[] {
  return variants.map((name) => {
    const row: Record<string, unknown> = { variantName: name };
    for (const a of attributeList) {
      const v = attributes.get(name)?.get(a);
      if (v) row[`attr_${scrub(a)}`] = v;
    }
    // Open Sales Orders: no Sales Order is held here (Selling).
    row.openOrders = 0;
    row.currentStock = stock.get(name)?.actual || 0;
    row.inProduction = stock.get(name)?.planned || 0;
    row.avgBuyingPriceListRate = buying.get(name) || 0;
    row.avgSellingPriceListRate = selling.get(name) || 0;
    return row;
  });
}

// --- Stock Analytics ------------------------------------------------------------------------------

export type AnalyticsRange = "Weekly" | "Monthly" | "Quarterly" | "Yearly";
export interface FiscalYear {
  name: string;
  start: string;
  end: string;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};
/** relativedelta(months=n, days=-1) from a date. */
const monthsLess1 = (s: string, n: number) => {
  const [y, m, d] = s.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return addDays(ymd(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last)))), -1);
};

export function fiscalYearOf(day: string, years: readonly FiscalYear[]): FiscalYear | null {
  return years.find((y) => y.start <= day && day <= y.end) ?? null;
}

/** round_down_to_nearest_frequency. */
export function roundDown(day: string, range: AnalyticsRange, years: readonly FiscalYear[]): string {
  if (range === "Monthly") return `${day.slice(0, 8)}01`;
  if (range === "Quarterly") {
    const m = Math.floor((+day.slice(5, 7) - 1) / 3) * 3 + 1;
    return `${day.slice(0, 4)}-${String(m).padStart(2, "0")}-01`;
  }
  if (range === "Weekly") {
    // frappe get_first_day_of_week: Sunday, the old site's System Settings first day of the week.
    const d = parse(day);
    return addDays(day, -d.getUTCDay());
  }
  return fiscalYearOf(day, years)?.start ?? day;
}

/** get_period_date_ranges: at most 52 periods from the rounded-down From Date to To Date. */
export function periodRanges(fromDate: string, toDate: string, range: AnalyticsRange, years: readonly FiscalYear[]): [string, string][] {
  let from = roundDown(fromDate, range, years);
  const inc = range === "Monthly" ? 1 : range === "Quarterly" ? 3 : range === "Yearly" ? 12 : 1;
  const out: [string, string][] = [];
  for (let i = 1; i < 53; i += inc) {
    let end = range === "Weekly" ? addDays(from, 6) : monthsLess1(from, inc);
    if (end > toDate) end = toDate;
    out.push([from, end]);
    from = addDays(end, 1);
    if (end === toDate) break;
  }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO week number (Python's isocalendar()[1]). */
function isoWeek(day: string): number {
  const d = parse(day);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

/** get_period: the column's label. */
export function periodLabel(day: string, range: AnalyticsRange, years: readonly FiscalYear[]): string {
  if (range === "Weekly") return `Week ${isoWeek(day)} ${day.slice(0, 4)}`;
  if (range === "Monthly") return `${MONTHS[+day.slice(5, 7) - 1]} ${day.slice(0, 4)}`;
  if (range === "Quarterly") return `Quarter ${Math.floor((+day.slice(5, 7) - 1) / 3) + 1} ${day.slice(0, 4)}`;
  return fiscalYearOf(day, years)?.name ?? "";
}

export interface AnalyticsSle {
  itemCode: string;
  warehouse: string;
  postingDate: string;
  actualQty: number;
  qtyAfterTransaction: number;
  stockValueDifference: number;
  voucherType: string;
  batchNo: string | null;
}

/**
 * stock_analytics.py: each item's balance (value or quantity) at the end of each period, from its ledger
 * entries in posting order — a reconciliation without a batch sets the warehouse's quantity — carried into
 * the periods with no entry, blank for a period that has not begun.
 */
export function stockAnalytics(
  entries: readonly AnalyticsSle[],
  items: readonly { name: string; itemName: string; itemGroup: string | null; brand: string | null; stockUom: string }[],
  f: { fromDate: string; toDate: string; range: AnalyticsRange; valueQuantity: "Value" | "Quantity" },
  years: readonly FiscalYear[],
  today: string,
): { columns: { key: string; label: string }[]; rows: Record<string, unknown>[] } {
  const ranges = periodRanges(f.fromDate, f.toDate, f.range, years);
  const expected = ranges.map(([, end]) => periodLabel(end, f.range, years));
  type Wh = Map<string, number>;
  const data = new Map<string, Map<string, Wh>>();
  const fillIntermediate = (item: string, current: string) => {
    let previous: Wh | undefined;
    for (const p of expected) {
      if (p === current) return;
      const byPeriod = data.get(item);
      if (byPeriod && !byPeriod.get(p) && previous) byPeriod.set(p, new Map(previous));
      previous = data.get(item)?.get(p);
    }
  };
  for (const d of entries) {
    const period = periodLabel(d.postingDate, f.range, years);
    fillIntermediate(d.itemCode, period);
    const byPeriod = data.get(d.itemCode);
    if (byPeriod && !byPeriod.get(period)) byPeriod.set(period, new Map(byPeriod.get("balance")));
    let qtyDiff: number;
    if (d.voucherType === "Stock Reconciliation" && !d.batchNo) {
      const bal = data.get(d.itemCode)?.get("balance")?.get(d.warehouse) || 0;
      qtyDiff = d.qtyAfterTransaction - bal;
    } else qtyDiff = d.actualQty;
    const value = f.valueQuantity === "Quantity" ? qtyDiff : d.stockValueDifference;
    if (!data.has(d.itemCode)) data.set(d.itemCode, new Map());
    const item = data.get(d.itemCode)!;
    if (!item.has("balance")) item.set("balance", new Map());
    if (!item.get("balance")!.has(d.warehouse)) item.get("balance")!.set(d.warehouse, 0);
    if (!item.has(period)) item.set(period, new Map());
    if (!item.get(period)!.has(d.warehouse)) item.get(period)!.set(d.warehouse, 0);
    item.get("balance")!.set(d.warehouse, item.get("balance")!.get(d.warehouse)! + value);
    item.get(period)!.set(d.warehouse, item.get("balance")!.get(d.warehouse)!);
  }
  const columns = expected.map((label) => ({ key: `p_${scrub(label)}`, label }));
  const rows = items.map((i) => {
    const row: Record<string, unknown> = { name: i.name, itemName: i.itemName, itemGroup: i.itemGroup, brand: i.brand, uom: i.stockUom };
    let previous = 0;
    ranges.forEach(([start, end], k) => {
      const label = periodLabel(end, f.range, years);
      const pd = data.get(i.name)?.get(label);
      if (pd && pd.size) {
        previous = [...pd.values()].reduce((s, v) => s + v, 0);
        row[columns[k].key] = previous;
      } else row[columns[k].key] = today >= start ? previous : null;
    });
    return row;
  });
  return { columns, rows };
}

// --- Requested Items To Be Transferred ------------------------------------------------------------

/** The query report: submitted Material Transfer / Issue requests (not stopped) with quantity left to transfer, oldest first. */
export function requestedItemsToBeTransferred(
  rows: readonly { materialRequest: string; date: string; type: string; docStatus: number; status: string; itemCode: string; qty: number; orderedQty: number; itemName: string | null; description: string | null; company: string | null }[],
) {
  return rows
    .filter((r) => (r.type === "Material Transfer" || r.type === "Material Issue") && r.docStatus === 1 && r.status !== "Stopped" && (r.orderedQty || 0) < (r.qty || 0))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i))
    .map(({ r }) => ({
      materialRequest: r.materialRequest, date: r.date, itemCode: r.itemCode, qty: r.qty, transferredQty: r.orderedQty, qtyToTransfer: r.qty - (r.orderedQty || 0),
      itemName: r.itemName, description: r.description, company: r.company,
    }));
}
