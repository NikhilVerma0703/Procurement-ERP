// The old Buying workspace's reports that work from this module's data (the final Buying audit, 30-11-2026;
// docs/purchase/16 §8): ERPNext 14.92.14's report code, ported. The server reads the rows (report-data.ts); this
// works them out as the old report did. Pure, so tests/purchase/buying-reports.test.ts runs them on the old site's
// own rows (the backup of 30-11-2026) against the old reports' own queries.
//
// Where the old code left an order or a pick to the database (MariaDB's GROUP BY, a Python set), this says which it
// takes, so the answer is the same every time.

/** Frappe's flt(x, precision): rounded half away from zero, as Python's round on a float string. */
export function flt(v: unknown, precision?: number): number {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  if (!Number.isFinite(n)) return 0;
  if (precision === undefined) return n;
  const f = 10 ** precision;
  return Math.sign(n) * Math.round(Math.abs(n) * f + 1e-9) / f;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "YYYY-MM-DD" → its parts (no time zone: dates are calendar dates). */
function ymd(d: string): { y: number; m: number; day: number } {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return { y, m, day };
}
const iso = (y: number, m: number, day: number) => `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
/** The day before the first of the month `months` after this date's month (add_to_date(months, days=-1) from a 1st). */
function addMonthsMinusDay(d: string, months: number): string {
  const { y, m, day } = ymd(d);
  const t = new Date(Date.UTC(y, m - 1 + months, day));
  // relativedelta clamps the day to the month's last; from a 1st it never needs to.
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
const nextDay = (d: string) => {
  const { y, m, day } = ymd(d);
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10);
};

/** The Indian financial year a date falls in (the old site's Fiscal Years: 1 April to 31 March). */
export function fiscalYearOf(date: string): { name: string; start: string; end: string } {
  const { y, m } = ymd(date);
  const s = m >= 4 ? y : y - 1;
  return { name: `${s}-${s + 1}`, start: iso(s, 4, 1), end: iso(s + 1, 3, 31) };
}
/** A fiscal year by its name ("2025-2026"), or null. */
export function fiscalYearNamed(name: string): { name: string; start: string; end: string } | null {
  const m = /^(\d{4})-(\d{4})$/.exec(name);
  if (!m || Number(m[2]) !== Number(m[1]) + 1) return null;
  return fiscalYearOf(`${m[1]}-04-01`);
}
/** The fiscal years the old site had (2023-2024 on), to the one holding `today`. */
export function fiscalYearNames(today: string): string[] {
  const last = Number(fiscalYearOf(today).name.slice(0, 4));
  const out: string[] = [];
  for (let s = 2023; s <= last; s++) out.push(`${s}-${s + 1}`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Purchase Order Analysis (buying/report/purchase_order_analysis).

export interface PoAnalysisInput {
  /** The PO item's own name (its group-by key). */
  name: string;
  date: string;
  requiredDate: string | null;
  project: string | null;
  purchaseOrder: string;
  status: string;
  supplier: string;
  itemCode: string;
  qty: number;
  receivedQty: number;
  /** Purchase Invoice items' qty against the row (none are entered here). */
  billedQty: number;
  /** base_amount. */
  amount: number;
  /** billed_amt × the PO's conversion rate. */
  billedAmount: number;
  /** The submitted receipts' base_amount against the row. */
  receivedQtyAmount: number;
  warehouse: string | null;
  company: string;
}

export interface PoAnalysisRow extends PoAnalysisInput {
  pendingQty: number;
  pendingAmount: number;
  qtyToBill: number;
}

/** prepare_data: the rows (or one per PO when grouped) and the donut's Amount to Bill / Billed Amount. */
export function purchaseOrderAnalysis(input: readonly PoAnalysisInput[], opts: { groupByPo: boolean }): { rows: PoAnalysisRow[]; chart: { labels: string[]; values: number[] } | null } {
  if (!input.length) return { rows: [], chart: null };
  let completed = 0;
  let pending = 0;
  const rows: PoAnalysisRow[] = input.map((r) => ({
    ...r,
    pendingQty: r.qty - r.receivedQty,
    pendingAmount: r.amount - r.billedAmount,
    qtyToBill: flt(r.qty) - flt(r.billedQty),
  }));
  for (const r of rows) {
    completed += r.billedAmount;
    pending += r.pendingAmount;
  }
  const chart = { labels: ["Amount to Bill", "Billed Amount"], values: [pending, completed] };
  if (!opts.groupByPo) return { rows, chart };
  const byPo = new Map<string, PoAnalysisRow>();
  const SUM = ["qty", "receivedQty", "pendingQty", "billedQty", "qtyToBill", "amount", "receivedQtyAmount", "billedAmount", "pendingAmount"] as const;
  for (const r of rows) {
    const at = byPo.get(r.purchaseOrder);
    if (!at) {
      byPo.set(r.purchaseOrder, { ...r });
      continue;
    }
    // min(getdate(a), getdate(b)): a row without a Required By would have failed there; it is skipped here.
    if (r.requiredDate && (!at.requiredDate || r.requiredDate < at.requiredDate)) at.requiredDate = r.requiredDate;
    for (const k of SUM) at[k] = flt(r[k]) + flt(at[k]);
  }
  return { rows: [...byPo.values()], chart };
}

// ---------------------------------------------------------------------------------------------
// Requested Items to Order and Receive (buying/report/requested_items_to_order_and_receive).

export interface RequestedItemInput {
  materialRequest: string;
  date: string;
  requiredDate: string | null;
  itemCode: string;
  itemName: string | null;
  description: string | null;
  uom: string;
  stockUom: string;
  qty: number;
  stockQty: number;
  orderedQty: number;
  receivedQty: number;
  company: string;
}
export interface RequestedItemRow extends RequestedItemInput {
  qtyToReceive: number;
  qtyToOrder: number;
}

/**
 * get_data's GROUP BY mr.name, mr_item.item_code (rows of one item on one request summed; the first row's dates,
 * names and UOMs, as MariaDB gave them), ordered by the request's date and Required By; then prepare_data.
 */
export function requestedItemsToOrderAndReceive(input: readonly RequestedItemInput[], opts: { groupByMr: boolean }): {
  rows: RequestedItemRow[];
  chart: { labels: string[]; datasets: { name: string; values: number[] }[] } | null;
} {
  const grouped = new Map<string, RequestedItemRow>();
  for (const r of input) {
    const k = `${r.materialRequest}\u0000${r.itemCode}`;
    const at = grouped.get(k);
    if (!at) {
      grouped.set(k, { ...r, qtyToReceive: 0, qtyToOrder: 0 });
      continue;
    }
    at.qty += r.qty;
    at.stockQty += r.stockQty;
    at.orderedQty += r.orderedQty;
    at.receivedQty += r.receivedQty;
  }
  const data = [...grouped.values()].map((r) => ({ ...r, qtyToReceive: r.stockQty - r.receivedQty, qtyToOrder: r.stockQty - r.orderedQty }));
  // .orderby(mr.transaction_date, mr.schedule_date): the request's own Required By.
  const items = new Map<string, { qtyToOrder: number; orderedQty: number; receivedQty: number; qtyToReceive: number }>();
  const SUM = ["qty", "stockQty", "orderedQty", "receivedQty", "qtyToReceive", "qtyToOrder"] as const;
  const byMr = new Map<string, RequestedItemRow>();
  for (const r of data) {
    const it = items.get(r.itemCode);
    if (!it) items.set(r.itemCode, { qtyToOrder: flt(r.qtyToOrder, 2), orderedQty: flt(r.orderedQty, 2), receivedQty: flt(r.receivedQty, 2), qtyToReceive: flt(r.qtyToReceive, 2) });
    else {
      it.qtyToOrder += flt(r.qtyToOrder);
      it.orderedQty += flt(r.orderedQty);
      it.receivedQty += flt(r.receivedQty);
      it.qtyToReceive += flt(r.qtyToReceive);
    }
    if (opts.groupByMr) {
      const at = byMr.get(r.materialRequest);
      if (!at) byMr.set(r.materialRequest, { ...r });
      else {
        if (r.requiredDate && (!at.requiredDate || r.requiredDate < at.requiredDate)) at.requiredDate = r.requiredDate;
        for (const k of SUM) at[k] += flt(r[k]);
      }
    }
  }
  const first30 = [...items.entries()].slice(0, 30);
  const chart = data.length
    ? {
        labels: first30.map(([k]) => k),
        datasets: [
          { name: "Qty to Order", values: first30.map(([, v]) => v.qtyToOrder) },
          { name: "Ordered Qty", values: first30.map(([, v]) => v.orderedQty) },
          { name: "Received Qty", values: first30.map(([, v]) => v.receivedQty) },
          { name: "Qty to Receive", values: first30.map(([, v]) => v.qtyToReceive) },
        ],
      }
    : null;
  return { rows: opts.groupByMr ? [...byMr.values()] : data, chart };
}

// ---------------------------------------------------------------------------------------------
// Procurement Tracker (buying/report/procurement_tracker).

export interface TrackerMrRow {
  /** The request row's name. */
  name: string;
  parent: string;
  transactionDate: string;
  perOrdered: number;
  owner: string | null;
  amount: number;
  qty: number;
  itemCode: string;
  uom: string;
  status: string;
  project: string | null;
  costCenter: string | null;
}
export interface TrackerPoRow {
  /** The PO row's name. */
  name: string;
  parent: string;
  costCenter: string | null;
  project: string | null;
  warehouse: string | null;
  materialRequest: string | null;
  materialRequestItem: string | null;
  itemCode: string;
  stockUom: string;
  qty: number;
  amount: number;
  baseAmount: number;
  scheduleDate: string | null;
  transactionDate: string;
  supplier: string;
  status: string;
  owner: string | null;
}
export interface TrackerRow {
  materialRequestDate: string | null;
  materialRequestNo: string | null;
  costCenter: string | null;
  project: string | null;
  requestingSite: string | null;
  requestor: string | null;
  itemCode: string;
  quantity: number;
  unitOfMeasurement: string;
  status: string;
  purchaseOrderDate: string | null;
  purchaseOrder: string | null;
  supplier: string | null;
  estimatedCost: number;
  actualCost: number;
  purchaseOrderAmt: number;
  purchaseOrderAmtInCompanyCurrency: number;
  expectedDeliveryDate: string | null;
  actualDeliveryDate: string | null;
}

/**
 * get_data: the request rows nothing was ordered against (per_ordered 0), then each PO row once per request row it
 * names. `receiptDates` is a PO row's receipt date (frappe._dict over the receipts: the last one read wins; here the
 * latest), `invoiceAmounts` its invoiced amount (none here).
 */
export function procurementTracker(mrRows: readonly TrackerMrRow[], poRows: readonly TrackerPoRow[], receiptDates: ReadonlyMap<string, string>, invoiceAmounts: ReadonlyMap<string, number> = new Map()): TrackerRow[] {
  const mrByName = new Map<string, TrackerMrRow[]>();
  const out: TrackerRow[] = [];
  for (const r of mrRows) {
    if (r.perOrdered) {
      if (!mrByName.has(r.name)) mrByName.set(r.name, []);
      mrByName.get(r.name)!.push(r);
    } else {
      out.push({
        materialRequestDate: r.transactionDate, materialRequestNo: r.parent, costCenter: r.costCenter, project: r.project, requestingSite: null,
        requestor: r.owner, itemCode: r.itemCode, quantity: flt(r.qty), unitOfMeasurement: r.uom, status: r.status, purchaseOrderDate: null,
        purchaseOrder: null, supplier: null, estimatedCost: flt(r.amount), actualCost: 0, purchaseOrderAmt: 0, purchaseOrderAmtInCompanyCurrency: 0,
        expectedDeliveryDate: null, actualDeliveryDate: null,
      });
    }
  }
  for (const po of poRows) {
    const mrs: (TrackerMrRow | null)[] = (po.materialRequestItem && mrByName.get(po.materialRequestItem)) || [null];
    for (const mr of mrs) {
      out.push({
        materialRequestDate: mr?.transactionDate ?? null, costCenter: po.costCenter, project: po.project, requestingSite: po.warehouse,
        requestor: po.owner, materialRequestNo: po.materialRequest, itemCode: po.itemCode, quantity: flt(po.qty), unitOfMeasurement: po.stockUom,
        status: po.status, purchaseOrderDate: po.transactionDate, purchaseOrder: po.parent, supplier: po.supplier, estimatedCost: flt(mr?.amount),
        actualCost: flt(invoiceAmounts.get(po.name)) || flt(po.amount), purchaseOrderAmt: flt(po.amount), purchaseOrderAmtInCompanyCurrency: flt(po.baseAmount),
        expectedDeliveryDate: po.scheduleDate, actualDeliveryDate: receiptDates.get(po.name) ?? null,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Purchase Order Trends and Purchase Receipt Trends (controllers/trends.py).

export type TrendsBasedOn = "Item" | "Item Group" | "Supplier" | "Supplier Group" | "Project";
export type TrendsGroupBy = "" | "Item" | "Supplier";
export type TrendsPeriod = "Monthly" | "Quarterly" | "Half-Yearly" | "Yearly";

export interface TrendsLine {
  /** The document's date the period is read from (transaction_date, or the receipt's posting_date). */
  date: string;
  itemCode: string;
  itemName: string | null;
  itemGroup: string | null;
  supplier: string;
  supplierGroup: string | null;
  project: string | null;
  stockQty: number;
  baseNetAmount: number;
}

export interface TrendsColumn {
  key: string;
  label: string;
  kind: "text" | "float" | "currency";
}

/** get_period_date_ranges: the periods of a fiscal year, each [start, end]. */
export function periodDateRanges(period: TrendsPeriod, fy: { start: string; end: string }): [string, string][] {
  const inc = { Monthly: 1, Quarterly: 3, "Half-Yearly": 6, Yearly: 12 }[period];
  const out: [string, string][] = [];
  let start = fy.start;
  for (let i = 1; i < 13; i += inc) {
    let end = addMonthsMinusDay(start, inc);
    if (end > fy.end) end = fy.end;
    out.push([start, end]);
    start = nextDay(end);
    if (end === fy.end) break;
  }
  return out;
}

const mon = (d: string) => MONTHS[ymd(d).m - 1];

/** MariaDB's utf8mb4_unicode_ci GROUP BY order, near enough: case and accents ignored, then the text. */
const ciCompare = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * The trends report: the based-on columns, the group-by column when chosen, each period's Qty and Amt, then Total(Qty)
 * and Total(Amt). With a group-by, each based-on row is followed by one row per group-by value (the based-on cells
 * blank), as get_data built them. `lines` are the year's submitted lines (status not Closed for a PO) already.
 */
export function trends(lines: readonly TrendsLine[], opts: { basedOn: TrendsBasedOn; groupBy: TrendsGroupBy; period: TrendsPeriod; fiscalYear: { name: string; start: string; end: string } }): {
  columns: TrendsColumn[];
  rows: Record<string, string | number | null>[];
} {
  if (opts.groupBy && opts.groupBy === opts.basedOn) throw new Error("'Based On' and 'Group By' can not be same");
  const based: TrendsColumn[] =
    opts.basedOn === "Item" ? [{ key: "item", label: "Item", kind: "text" }, { key: "item_name", label: "Item Name", kind: "text" }]
    : opts.basedOn === "Item Group" ? [{ key: "item_group", label: "Item Group", kind: "text" }]
    : opts.basedOn === "Supplier" ? [{ key: "supplier", label: "Supplier", kind: "text" }, { key: "supplier_group", label: "Supplier Group", kind: "text" }]
    : opts.basedOn === "Supplier Group" ? [{ key: "supplier_group", label: "Supplier Group", kind: "text" }]
    : [{ key: "project", label: "Project", kind: "text" }];
  const ranges = periodDateRanges(opts.period, opts.fiscalYear);
  const periods: TrendsColumn[] = [];
  if (opts.period === "Yearly") {
    periods.push({ key: "p0_qty", label: `${opts.fiscalYear.name} (Qty)`, kind: "float" }, { key: "p0_amt", label: `${opts.fiscalYear.name} (Amt)`, kind: "currency" });
  } else {
    ranges.forEach(([s, e], i) => {
      const name = opts.period === "Monthly" ? mon(s) : `${mon(s)}-${mon(e)}`;
      periods.push({ key: `p${i}_qty`, label: `${name} (Qty)`, kind: "float" }, { key: `p${i}_amt`, label: `${name} (Amt)`, kind: "currency" });
    });
  }
  const group: TrendsColumn[] = opts.groupBy ? [{ key: "group_by", label: opts.groupBy, kind: "text" }] : [];
  const columns = [...based, ...group, ...periods, { key: "total_qty", label: "Total(Qty)", kind: "float" as const }, { key: "total_amt", label: "Total(Amt)", kind: "currency" as const }];
  const inYear = lines.filter((l) => l.date >= opts.fiscalYear.start && l.date <= opts.fiscalYear.end);
  // Project: only lines that name one (… IS Not NULL).
  const usable = opts.basedOn === "Project" ? inYear.filter((l) => l.project) : inYear;
  const keyOf = (l: TrendsLine): string =>
    opts.basedOn === "Item" ? l.itemCode : opts.basedOn === "Item Group" ? l.itemGroup ?? "" : opts.basedOn === "Supplier" ? l.supplier : opts.basedOn === "Supplier Group" ? l.supplierGroup ?? "" : l.project ?? "";
  const subKeyOf = (l: TrendsLine) => (opts.groupBy === "Item" ? l.itemCode : l.supplier);
  const sums = (ls: readonly TrendsLine[]) => {
    const out: Record<string, number | null> = {};
    if (opts.period === "Yearly") {
      out.p0_qty = ls.reduce((a, l) => a + l.stockQty, 0);
      out.p0_amt = ls.reduce((a, l) => a + l.baseNetAmount, 0);
    } else {
      ranges.forEach(([s, e], i) => {
        // SUM(IF(date BETWEEN s AND e, x, NULL)): NULL when no line falls in the period.
        const inP = ls.filter((l) => l.date >= s && l.date <= e);
        out[`p${i}_qty`] = inP.length ? inP.reduce((a, l) => a + l.stockQty, 0) : null;
        out[`p${i}_amt`] = inP.length ? inP.reduce((a, l) => a + l.baseNetAmount, 0) : null;
      });
    }
    out.total_qty = ls.reduce((a, l) => a + l.stockQty, 0);
    out.total_amt = ls.reduce((a, l) => a + l.baseNetAmount, 0);
    return out;
  };
  const byKey = new Map<string, TrendsLine[]>();
  for (const l of usable) {
    const k = keyOf(l);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(l);
  }
  const rows: Record<string, string | number | null>[] = [];
  for (const k of [...byKey.keys()].sort(ciCompare)) {
    const ls = byKey.get(k)!;
    const first = ls[0];
    const head: Record<string, string | number | null> = {};
    if (opts.basedOn === "Item") Object.assign(head, { item: first.itemCode, item_name: first.itemName });
    else if (opts.basedOn === "Item Group") head.item_group = first.itemGroup;
    else if (opts.basedOn === "Supplier") Object.assign(head, { supplier: first.supplier, supplier_group: first.supplierGroup });
    else if (opts.basedOn === "Supplier Group") head.supplier_group = first.supplierGroup;
    else head.project = first.project;
    if (opts.groupBy) head.group_by = "";
    rows.push({ ...head, ...sums(ls) });
    if (!opts.groupBy) continue;
    const subs = new Map<string, TrendsLine[]>();
    for (const l of ls) {
      const s = subKeyOf(l);
      if (!subs.has(s)) subs.set(s, []);
      subs.get(s)!.push(l);
    }
    for (const s of [...subs.keys()].sort(ciCompare)) {
      const blank: Record<string, string | number | null> = Object.fromEntries(based.map((c) => [c.key, ""]));
      rows.push({ ...blank, group_by: s, ...sums(subs.get(s)!) });
    }
  }
  return { columns, rows };
}

/** Purchase Order Trends' line chart: each period's Amt summed over the based-on rows (not the group-by rows). */
export function trendsChart(columns: readonly TrendsColumn[], rows: readonly Record<string, string | number | null>[], groupBy: TrendsGroupBy): { labels: string[]; values: number[] } {
  const amt = columns.filter((c) => /^p\d+_amt$/.test(c.key));
  const firstKey = columns[0].key;
  const heads = groupBy ? rows.filter((r) => r[firstKey] !== "" && r.group_by === "") : rows;
  return { labels: amt.map((c) => c.label.replace(/ \(Amt\)$/, "")), values: amt.map((c) => heads.reduce((a, r) => a + (Number(r[c.key]) || 0), 0)) };
}

/** Purchase Receipt Trends' bar chart (Top Suppliers on the dashboard): the ten largest Total(Amt). */
export function topTrendsRows(rows: readonly Record<string, string | number | null>[], columns: readonly TrendsColumn[], groupBy: TrendsGroupBy): { labels: string[]; values: number[] } {
  const firstKey = columns[0].key;
  const heads = groupBy ? rows.filter((r) => r[firstKey]) : rows;
  const top = [...heads].sort((a, b) => (Number(b.total_amt) || 0) - (Number(a.total_amt) || 0)).slice(0, 10);
  return { labels: top.map((r) => String(r[firstKey] ?? "")), values: top.map((r) => Number(r.total_amt) || 0) };
}

// ---------------------------------------------------------------------------------------------
// Purchase Analytics (selling/report/sales_analytics, run for Purchase Order / Receipt / Invoice).

export type AnalyticsTree = "Supplier Group" | "Supplier" | "Item Group" | "Item";
export type AnalyticsRange = "Weekly" | "Monthly" | "Quarterly" | "Yearly";

export interface AnalyticsEntry {
  /** The supplier, item or item group (for Supplier Group: the supplier, mapped to its group). */
  entity: string;
  entityName?: string | null;
  stockUom?: string | null;
  value: number;
  date: string;
}
export interface TreeNode {
  name: string;
  parent: string | null;
}

/** ISO week number and its year's calendar year as Python's isocalendar()[1] and date.year. */
function isoWeek(d: string): number {
  const { y, m, day } = ymd(d);
  const t = new Date(Date.UTC(y, m - 1, day));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

/** get_period: the column a date counts in. */
export function analyticsPeriod(date: string, range: AnalyticsRange): string {
  const { y, m } = ymd(date);
  if (range === "Weekly") return `Week ${isoWeek(date)} ${y}`;
  if (range === "Monthly") return `${MONTHS[m - 1]} ${y}`;
  if (range === "Quarterly") return `Quarter ${Math.floor((m - 1) / 3) + 1} ${y}`;
  return fiscalYearOf(date).name;
}

/** get_period_date_ranges: each period's last day, from the first period holding from_date to to_date. */
export function analyticsPeriodEnds(from: string, to: string, range: AnalyticsRange): string[] {
  const inc = { Monthly: 1, Quarterly: 3, Yearly: 12, Weekly: 1 }[range];
  let start = from;
  if (range === "Monthly" || range === "Quarterly") start = `${from.slice(0, 8)}01`;
  else if (range === "Yearly") start = fiscalYearOf(from).start;
  else {
    // relativedelta(weekday=MO(-1)): back to the Monday on or before.
    const { y, m, day } = ymd(from);
    const t = new Date(Date.UTC(y, m - 1, day));
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    start = t.toISOString().slice(0, 10);
  }
  const ends: string[] = [];
  for (let i = 1; i < 53; i++) {
    let end: string;
    if (range === "Weekly") {
      const { y, m, day } = ymd(start);
      end = new Date(Date.UTC(y, m - 1, day + 6)).toISOString().slice(0, 10);
    } else end = addMonthsMinusDay(start, inc);
    if (end > to) end = to;
    ends.push(end);
    start = nextDay(end);
    if (end === to) break;
  }
  return ends;
}

export interface AnalyticsRow {
  entity: string;
  entityName?: string | null;
  stockUom?: string | null;
  indent?: number;
  values: number[];
  total: number;
}

/**
 * Analytics.run for the purchase DocTypes: one row per supplier or item (in the order the entries first name them),
 * or the group tree (every group in tree order, each with its children's sums added) for Supplier Group and Item
 * Group. `periods` are the column labels (from analyticsPeriodEnds).
 */
export function purchaseAnalytics(entries: readonly AnalyticsEntry[], opts: { tree: AnalyticsTree; range: AnalyticsRange; from: string; to: string; groups?: readonly TreeNode[] }): { periods: string[]; rows: AnalyticsRow[] } {
  const periods = analyticsPeriodEnds(opts.from, opts.to, opts.range).map((e) => analyticsPeriod(e, opts.range));
  const data = new Map<string, Map<string, number>>();
  const names = new Map<string, string | null | undefined>();
  const uoms = new Map<string, string | null | undefined>();
  for (const e of entries) {
    const p = analyticsPeriod(e.date, opts.range);
    if (!data.has(e.entity)) data.set(e.entity, new Map());
    const m = data.get(e.entity)!;
    m.set(p, (m.get(p) ?? 0) + flt(e.value));
    if (!names.has(e.entity)) names.set(e.entity, e.entityName);
    if (opts.tree === "Item") uoms.set(e.entity, e.stockUom);
  }
  if (opts.tree === "Supplier" || opts.tree === "Item") {
    const rows = [...data.entries()].map(([entity, m]) => {
      const values = periods.map((p) => flt(m.get(p) ?? 0));
      return { entity, entityName: names.get(entity) ?? null, ...(opts.tree === "Item" ? { stockUom: uoms.get(entity) ?? null } : {}), values, total: values.reduce((a, b) => a + b, 0) };
    });
    return { periods, rows };
  }
  // get_rows_by_group: from the last group in tree order up, each adds its sums to its parent's.
  const groups = opts.groups ?? [];
  const depth = new Map<string, number>();
  for (const g of groups) depth.set(g.name, g.parent ? (depth.get(g.parent) ?? 0) + 1 : 0);
  const out: AnalyticsRow[] = [];
  for (const g of [...groups].reverse()) {
    const m = data.get(g.name) ?? new Map<string, number>();
    const values = periods.map((p) => flt(m.get(p) ?? 0));
    if (g.parent) {
      if (!data.has(g.parent)) data.set(g.parent, new Map());
      const pm = data.get(g.parent)!;
      periods.forEach((p, i) => pm.set(p, (pm.get(p) ?? 0) + values[i]));
    }
    out.unshift({ entity: g.name, indent: depth.get(g.name) ?? 0, values, total: values.reduce((a, b) => a + b, 0) });
  }
  return { periods, rows: out };
}

/** A tree in its lft order: by the old row's lft where every group has one, else depth first by name. */
export function treeOrder(nodes: readonly (TreeNode & { lft?: number | null })[]): TreeNode[] {
  if (nodes.length && nodes.every((n) => typeof n.lft === "number" && Number.isFinite(n.lft))) return [...nodes].sort((a, b) => a.lft! - b.lft!);
  const kids = new Map<string, (TreeNode & { lft?: number | null })[]>();
  for (const n of nodes) {
    const k = n.parent ?? "";
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k)!.push(n);
  }
  for (const l of kids.values()) l.sort((a, b) => ciCompare(a.name, b.name));
  const out: TreeNode[] = [];
  const known = new Set(nodes.map((n) => n.name));
  const walk = (n: TreeNode) => {
    out.push({ name: n.name, parent: n.parent });
    for (const c of kids.get(n.name) ?? []) walk(c);
  };
  for (const n of nodes.filter((x) => !x.parent || !known.has(x.parent)).sort((a, b) => ciCompare(a.name, b.name))) walk(n);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Supplier-Wise Sales Analytics (stock/report/supplier_wise_sales_analytics).

export interface ConsumedEntry {
  itemCode: string;
  itemName: string | null;
  description: string | null;
  stockUom: string | null;
  actualQty: number;
  stockValueDifference: number;
  voucherNo: string;
  voucherType: string;
}
export interface SupplierWiseRow {
  itemCode: string;
  itemName: string | null;
  description: string | null;
  stockUom: string | null;
  consumedQty: number;
  consumedAmount: number;
  deliveredQty: number;
  deliveredAmount: number;
  totalQty: number;
  totalAmount: number;
  suppliers: string;
}

/**
 * execute(): for each stock item a submitted receipt brought in (and its suppliers), what went out of stock in the
 * dates, Material Transfers left out. The old report joined a Python set of supplier names (an order that changed
 * from run to run); here they are in name order. Rows in the order the receipts first name the items.
 */
export function supplierWiseSalesAnalytics(itemSuppliers: ReadonlyMap<string, readonly string[]>, consumed: readonly ConsumedEntry[], transferVouchers: ReadonlySet<string>, supplier: string | null): SupplierWiseRow[] {
  const byItem = new Map<string, ConsumedEntry[]>();
  for (const c of consumed) {
    if (!byItem.has(c.itemCode)) byItem.set(c.itemCode, []);
    byItem.get(c.itemCode)!.push(c);
  }
  const out: SupplierWiseRow[] = [];
  for (const [itemCode, suppliers] of itemSuppliers) {
    if (supplier && !suppliers.includes(supplier)) continue;
    const cds = byItem.get(itemCode);
    if (!cds?.length) continue;
    let consumedQty = 0, consumedAmount = 0, deliveredQty = 0, deliveredAmount = 0;
    for (const cd of cds) {
      if (transferVouchers.has(cd.voucherNo)) continue;
      if (cd.voucherType === "Delivery Note" || cd.voucherType === "Sales Invoice") {
        deliveredQty += Math.abs(flt(cd.actualQty));
        deliveredAmount += Math.abs(flt(cd.stockValueDifference));
      } else {
        consumedQty += Math.abs(flt(cd.actualQty));
        consumedAmount += Math.abs(flt(cd.stockValueDifference));
      }
    }
    if (!(consumedQty || consumedAmount || deliveredQty || deliveredAmount)) continue;
    const last = cds[cds.length - 1];
    out.push({
      itemCode, itemName: last.itemName, description: last.description, stockUom: last.stockUom, consumedQty, consumedAmount, deliveredQty, deliveredAmount,
      totalQty: deliveredQty + consumedQty, totalAmount: deliveredAmount + consumedAmount, suppliers: [...new Set(suppliers)].sort(ciCompare).join(","),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Address And Contacts (selling/report/address_and_contacts), for Party Type Supplier.

export interface PartyAddress {
  party: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
  isPrimaryAddress: boolean;
}
export interface PartyContact {
  party: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  mobileNo: string | null;
  emailId: string | null;
  isPrimaryContact: boolean;
}
export interface AddressContactRow {
  supplier: string;
  supplierGroup: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  isPrimaryAddress: boolean;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  mobileNo: string | null;
  emailId: string | null;
  isPrimaryContact: boolean;
}

/**
 * get_party_addresses_and_contact: each party with its addresses and contacts side by side (the longer list sets the
 * row count; a party with neither still gets one empty row). Parties, addresses and contacts in the order given:
 * frappe.get_list's, last modified first.
 */
export function supplierAddressesAndContacts(
  parties: readonly { name: string; supplierGroup: string | null }[],
  addresses: readonly PartyAddress[],
  contacts: readonly PartyContact[],
): AddressContactRow[] {
  const addr = new Map<string, PartyAddress[]>();
  for (const a of addresses) {
    if (!addr.has(a.party)) addr.set(a.party, []);
    addr.get(a.party)!.push(a);
  }
  const cont = new Map<string, PartyContact[]>();
  for (const c of contacts) {
    if (!cont.has(c.party)) cont.set(c.party, []);
    cont.get(c.party)!.push(c);
  }
  const out: AddressContactRow[] = [];
  for (const p of parties) {
    const as = addr.get(p.name) ?? [];
    const cs = cont.get(p.name) ?? [];
    const n = Math.max(as.length, cs.length, 1);
    for (let i = 0; i < n; i++) {
      const a = as[i];
      const c = cs[i];
      out.push({
        supplier: p.name, supplierGroup: p.supplierGroup,
        addressLine1: a?.addressLine1 ?? null, addressLine2: a?.addressLine2 ?? null, city: a?.city ?? null, state: a?.state ?? null,
        postalCode: a?.pincode ?? null, country: a?.country ?? null, isPrimaryAddress: a?.isPrimaryAddress ?? false,
        firstName: c?.firstName ?? null, lastName: c?.lastName ?? null, phone: c?.phone ?? null, mobileNo: c?.mobileNo ?? null, emailId: c?.emailId ?? null,
        isPrimaryContact: c?.isPrimaryContact ?? false,
      });
    }
  }
  return out;
}
