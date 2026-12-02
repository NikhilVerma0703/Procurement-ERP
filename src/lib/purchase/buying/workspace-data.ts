// The Buying workspace's shortcut counts and the Buying dashboard's number cards and charts (the final Buying audit,
// 30-11-2026; docs/purchase/16 §1.1), each the old definition read from the backup (tabWorkspace Shortcut's
// stats_filter, tabNumber Card, tabDashboard Chart) over this module's tables. Server only.

import "server-only";
import { db } from "../server/db";
import { loadPoAnalysis, loadTrendsLines } from "./report-data";
import { fiscalYearOf, purchaseOrderAnalysis, topTrendsRows, trends, trendsChart } from "./reports";
import { addMonths } from "./report-params";

/** Item: enabled items; Material Request: Pending; Purchase Order: To Receive / To Receive and Bill. */
export async function shortcutCounts(): Promise<{ enabledItems: number; pendingRequests: number; ordersToReceive: number }> {
  const [items, mrs, pos] = await Promise.all([
    db.purchaseItem.count({ where: { disabled: false } }),
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM purchase_material_requests WHERE status = 'Pending'`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM purchase_orders WHERE status::text IN ('To Receive', 'To Receive and Bill')`,
  ]);
  return { enabledItems: items, pendingRequests: mrs[0]?.n ?? 0, ordersToReceive: pos[0]?.n ?? 0 };
}

/** The year Frappe's "this year" timespan meant: the calendar year. */
const calendarYear = (today: string) => ({ start: `${today.slice(0, 4)}-01-01`, end: `${today.slice(0, 4)}-12-31` });
/** Frappe's "last quarter": the calendar quarter before this one. */
export function lastQuarter(today: string): { start: string; end: string } {
  const y = Number(today.slice(0, 4));
  const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const [py, pq] = q === 0 ? [y - 1, 3] : [y, q - 1];
  const sm = pq * 3 + 1;
  const end = new Date(Date.UTC(py, sm + 2, 0)).toISOString().slice(0, 10);
  return { start: `${py}-${String(sm).padStart(2, "0")}-01`, end };
}

export interface BuyingNumbers {
  activeSuppliers: number;
  ordersToBill: number;
  ordersToReceive: number;
  annualPurchase: number;
}

/** The four number cards, for one company (the user's default company there). */
export async function numberCards(company: string, today: string): Promise<BuyingNumbers> {
  const y = calendarYear(today);
  const [sup, bill, recv, annual] = await Promise.all([
    db.purchaseSupplier.count({ where: { disabled: false } }),
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM purchase_orders o JOIN purchase_companies c ON c.id = o.company_id
      WHERE o.doc_status::text = 'Submitted' AND o.status::text IN ('To Receive and Bill', 'To Bill') AND c.code = ${company}`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM purchase_orders o JOIN purchase_companies c ON c.id = o.company_id
      WHERE o.doc_status::text = 'Submitted' AND o.status::text IN ('To Receive and Bill', 'To Receive') AND c.code = ${company}`,
    db.$queryRaw<{ v: number | null }[]>`
      SELECT sum(o.base_net_total)::float8 AS v FROM purchase_orders o JOIN purchase_companies c ON c.id = o.company_id
      WHERE o.doc_status::text = 'Submitted' AND o.status::text NOT IN ('Draft', 'Cancelled', 'Closed') AND c.code = ${company}
        AND o.transaction_date BETWEEN ${y.start}::date AND ${y.end}::date`,
  ]);
  return { activeSuppliers: sup, ordersToBill: bill[0]?.n ?? 0, ordersToReceive: recv[0]?.n ?? 0, annualPurchase: annual[0]?.v ?? 0 };
}

/** Purchase Order Trends' line (Monthly, based on Item), the year holding today. */
export async function poTrendsChart(company: string, today: string) {
  const fy = fiscalYearOf(today);
  const r = trends(await loadTrendsLines("Purchase Order", company, fy), { basedOn: "Item", groupBy: "", period: "Monthly", fiscalYear: fy });
  return trendsChart(r.columns, r.rows, "");
}

/** Top Suppliers: Purchase Receipt Trends (Monthly, based on Supplier), its ten largest. */
export async function topSuppliersChart(company: string, today: string) {
  const fy = fiscalYearOf(today);
  const r = trends(await loadTrendsLines("Purchase Receipt", company, fy), { basedOn: "Supplier", groupBy: "", period: "Monthly", fiscalYear: fy });
  return topTrendsRows(r.rows, r.columns, "");
}

/** Purchase Order Analysis' donut, with the report's default filters (the last month). */
export async function poAnalysisChart(company: string, today: string) {
  const rows = await loadPoAnalysis({ company, fromDate: addMonths(today, -1), toDate: today, purchaseOrder: null, statuses: [], project: null });
  return purchaseOrderAnalysis(rows, { groupByPo: false }).chart;
}

/** Material Request Analysis: last quarter's submitted Purchase requests, counted by status (Draft, Cancelled, Stopped out). */
export async function materialRequestAnalysis(today: string): Promise<{ labels: string[]; values: number[] }> {
  const q = lastQuarter(today);
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`
    SELECT status, count(*)::int AS n FROM purchase_material_requests
    WHERE doc_status::text = 'Submitted' AND material_request_type = 'Purchase' AND status NOT IN ('Draft', 'Cancelled', 'Stopped')
      AND transaction_date BETWEEN ${q.start}::date AND ${q.end}::date
    GROUP BY status ORDER BY n DESC, status`;
  return { labels: rows.map((r) => r.status), values: rows.map((r) => r.n) };
}
