// Stock Consumption's reports and dashboard figures (owner, 03-12-2026; stock/consumption.ts): every submitted
// Material Issue line — the consumption typed on Stock Consumption, and the Material Issues of the Stock Entry form,
// the old site's 4,041 among them (their department was never recorded: "(not recorded)"). Quantities are each
// item's stock unit; values are what the stock ledger took out (the row's amount, valued FIFO). Server-only.
import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "../server/db";

export const NOT_RECORDED = "(not recorded)";

export interface ConsumptionFilters {
  fromDate: string;
  toDate: string;
  itemCode?: string | null;
  department?: string | null;
  warehouse?: string | null;
  batch?: string | null;
  itemGroup?: string | null;
}

const where = (f: ConsumptionFilters) => Prisma.sql`
  e.purpose = 'Material Issue' AND e.doc_status = 'Submitted'
  AND e.posting_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date
  ${f.itemCode ? Prisma.sql`AND d.item_code = ${f.itemCode}` : Prisma.empty}
  ${f.department ? (f.department === NOT_RECORDED ? Prisma.sql`AND COALESCE(e.legacy->>'custom_department', '') = ''` : Prisma.sql`AND e.legacy->>'custom_department' = ${f.department}`) : Prisma.empty}
  ${f.warehouse ? Prisma.sql`AND d.source_warehouse_code = ${f.warehouse}` : Prisma.empty}
  ${f.batch ? Prisma.sql`AND e.legacy->>'custom_consumed_for_batch' ILIKE ${`%${f.batch}%`}` : Prisma.empty}
  ${f.itemGroup ? Prisma.sql`AND d.item_group = ${f.itemGroup}` : Prisma.empty}`;

const dept = Prisma.sql`COALESCE(NULLIF(e.legacy->>'custom_department', ''), ${NOT_RECORDED})`;

export interface ConsumptionLine {
  entry_id: string;
  stock_entry: string;
  posting_date: string;
  department: string;
  item_code: string;
  item_name: string;
  item_group: string;
  qty: number;
  uom: string;
  rate: number;
  amount: number;
  warehouse: string;
  batch: string;
  station: string;
  used_by: string;
}

/** Item-wise Consumption: every line, newest first (at most 20,000 a page load, as the other line reports). */
export async function loadConsumptionLines(f: ConsumptionFilters): Promise<ConsumptionLine[]> {
  return db.$queryRaw<ConsumptionLine[]>`
    SELECT e.id AS entry_id, e.number AS stock_entry, to_char(e.posting_date, 'YYYY-MM-DD') AS posting_date, ${dept} AS department,
           d.item_code, COALESCE(d.item_name, d.item_code) AS item_name, COALESCE(d.item_group, '') AS item_group,
           d.transfer_qty::float8 AS qty, COALESCE(d.stock_uom, d.uom, '') AS uom, d.valuation_rate::float8 AS rate, d.amount::float8 AS amount,
           COALESCE(d.source_warehouse_code, '') AS warehouse, COALESCE(e.legacy->>'custom_consumed_for_batch', '') AS batch,
           COALESCE(e.legacy->>'custom_station', '') AS station, COALESCE(e.legacy->>'custom_used_by', '') AS used_by
    FROM purchase_stock_entry_details d JOIN purchase_stock_entries e ON e.id = d.entry_id
    WHERE ${where(f)}
    ORDER BY e.posting_date DESC, e.posting_time DESC, e.number DESC, d.idx
    LIMIT 20000`;
}

export interface ConsumptionByDepartment {
  department: string;
  item_code: string;
  item_name: string;
  uom: string;
  qty: number;
  amount: number;
  entries: number;
  first_date: string;
  last_date: string;
}

/** Department-wise Consumption: per department and item, what was used and its value. */
export async function loadConsumptionByDepartment(f: ConsumptionFilters): Promise<ConsumptionByDepartment[]> {
  return db.$queryRaw<ConsumptionByDepartment[]>`
    SELECT ${dept} AS department, d.item_code, MAX(COALESCE(d.item_name, d.item_code)) AS item_name, MAX(COALESCE(d.stock_uom, d.uom, '')) AS uom,
           SUM(d.transfer_qty)::float8 AS qty, SUM(d.amount)::float8 AS amount, COUNT(DISTINCT e.id)::int AS entries,
           to_char(MIN(e.posting_date), 'YYYY-MM-DD') AS first_date, to_char(MAX(e.posting_date), 'YYYY-MM-DD') AS last_date
    FROM purchase_stock_entry_details d JOIN purchase_stock_entries e ON e.id = d.entry_id
    WHERE ${where(f)}
    GROUP BY 1, 2
    ORDER BY 1, SUM(d.amount) DESC`;
}

export interface ConsumptionDashboard {
  todayValue: number;
  todayEntries: number;
  monthValue: number;
  lastMonthValue: number;
  /** Items used in the last 30 days that have no stock left where they were used (the old site kept no reorder levels). */
  outOfStock: number;
  byDepartment: { department: string; amount: number }[];
  topItems: { item_code: string; item_name: string; uom: string; qty: number; amount: number }[];
  daily: { date: string; amount: number }[];
  forecast: { item_code: string; item_name: string; uom: string; warehouse: string; stock: number; perDay: number; daysLeft: number | null }[];
}

/**
 * The dashboard's figures on one day (IST): today's and this month's consumption value, last month's for comparison,
 * the departments and items that used most this month, the value per day over 30 days, and — for each item and
 * warehouse used in the last 30 days — how many days its stock lasts at that rate (stock ÷ average daily use; the
 * Consumables ERP's depletion forecast, on the ledger's own balance).
 */
export async function loadConsumptionDashboard(today: string): Promise<ConsumptionDashboard> {
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthStart = new Date(`${monthStart}T00:00:00Z`);
  lastMonthStart.setUTCMonth(lastMonthStart.getUTCMonth() - 1);
  const lm = lastMonthStart.toISOString().slice(0, 10);
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 29);
  const d30 = since.toISOString().slice(0, 10);
  const base = Prisma.sql`FROM purchase_stock_entry_details d JOIN purchase_stock_entries e ON e.id = d.entry_id WHERE e.purpose = 'Material Issue' AND e.doc_status = 'Submitted'`;

  const [[totals], byDepartment, topItems, daily, forecast] = await Promise.all([
    db.$queryRaw<{ today_value: number; today_entries: number; month_value: number; last_month_value: number }[]>`
      SELECT COALESCE(SUM(d.amount) FILTER (WHERE e.posting_date = ${today}::date), 0)::float8 AS today_value,
             COUNT(DISTINCT e.id) FILTER (WHERE e.posting_date = ${today}::date)::int AS today_entries,
             COALESCE(SUM(d.amount) FILTER (WHERE e.posting_date >= ${monthStart}::date AND e.posting_date <= ${today}::date), 0)::float8 AS month_value,
             COALESCE(SUM(d.amount) FILTER (WHERE e.posting_date >= ${lm}::date AND e.posting_date < ${monthStart}::date), 0)::float8 AS last_month_value
      ${base} AND e.posting_date >= ${lm}::date`,
    db.$queryRaw<{ department: string; amount: number }[]>`
      SELECT ${dept} AS department, SUM(d.amount)::float8 AS amount ${base} AND e.posting_date BETWEEN ${monthStart}::date AND ${today}::date
      GROUP BY 1 ORDER BY 2 DESC`,
    db.$queryRaw<{ item_code: string; item_name: string; uom: string; qty: number; amount: number }[]>`
      SELECT d.item_code, MAX(COALESCE(d.item_name, d.item_code)) AS item_name, MAX(COALESCE(d.stock_uom, d.uom, '')) AS uom,
             SUM(d.transfer_qty)::float8 AS qty, SUM(d.amount)::float8 AS amount
      ${base} AND e.posting_date BETWEEN ${monthStart}::date AND ${today}::date GROUP BY 1 ORDER BY 5 DESC LIMIT 10`,
    db.$queryRaw<{ date: string; amount: number }[]>`
      SELECT to_char(e.posting_date, 'YYYY-MM-DD') AS date, SUM(d.amount)::float8 AS amount
      ${base} AND e.posting_date BETWEEN ${d30}::date AND ${today}::date GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ item_code: string; item_name: string; uom: string; warehouse: string; stock: number; used: number }[]>`
      SELECT u.item_code, u.item_name, u.uom, u.warehouse, COALESCE(b.actual_qty, 0)::float8 AS stock, u.used
      FROM (SELECT d.item_code, MAX(COALESCE(d.item_name, d.item_code)) AS item_name, MAX(COALESCE(d.stock_uom, d.uom, '')) AS uom,
                   d.source_warehouse_code AS warehouse, SUM(d.transfer_qty)::float8 AS used
            ${base} AND e.posting_date BETWEEN ${d30}::date AND ${today}::date AND d.source_warehouse_code IS NOT NULL
            GROUP BY 1, 4) u
      LEFT JOIN purchase_bins b ON b.item_code = u.item_code AND b.warehouse_code = u.warehouse`,
  ]);

  return {
    todayValue: totals?.today_value ?? 0,
    todayEntries: totals?.today_entries ?? 0,
    monthValue: totals?.month_value ?? 0,
    lastMonthValue: totals?.last_month_value ?? 0,
    outOfStock: forecast.filter((r) => r.stock <= 0).length,
    byDepartment,
    topItems,
    daily,
    forecast: forecast
      .map((r) => {
        const perDay = r.used / 30;
        return { item_code: r.item_code, item_name: r.item_name, uom: r.uom, warehouse: r.warehouse, stock: r.stock, perDay, daysLeft: perDay > 0 ? r.stock / perDay : null };
      })
      .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity))
      .slice(0, 15),
  };
}
