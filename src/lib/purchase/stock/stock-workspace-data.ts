// What the Stock workspace page reads (app/purchase/stock; stock/stock-workspace.ts works it out). Read only. Server only.

import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { lastYearFrom } from "./stock-workspace";

export interface StockWorkspaceData {
  items: number;
  pendingMr: number;
  toBillPr: number;
  toBillDn: number;
  warehouses: number;
  stockValue: number;
  bins: { warehouse: string; isGroup: boolean; stockValue: number }[];
  receipts: { date: string; value: number }[];
  deliveries: { date: string; value: number }[];
  shortage: { label: string; value: number }[];
}

export async function loadStockWorkspace(db: PrismaClient, today: string): Promise<StockWorkspaceData> {
  const from = lastYearFrom(today);
  const count = async (sql: Prisma.Sql) => Number((await db.$queryRaw<{ c: number }[]>(sql))[0]?.c ?? 0);
  const [items, pendingMr, toBillPr, toBillDn, warehouses, stockValue, bins, receipts, deliveries, shortage] = await Promise.all([
    count(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_items WHERE NOT disabled`),
    count(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_material_requests WHERE status = 'Pending'`),
    count(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_receipts WHERE status = 'To Bill'`),
    count(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_delivery_notes WHERE status = 'To Bill'`),
    count(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_warehouses WHERE NOT disabled`),
    db.$queryRaw<{ v: number | null }[]>`SELECT SUM(stock_value)::float8 AS v FROM purchase_bins`,
    db.$queryRaw<{ warehouse: string; is_group: boolean; v: number }[]>`
      SELECT b.warehouse_code AS warehouse, COALESCE(w.is_group, false) AS is_group, b.stock_value::float8 AS v FROM purchase_bins b LEFT JOIN purchase_warehouses w ON w.code = b.warehouse_code`,
    db.$queryRaw<{ d: string; v: number }[]>`SELECT to_char(posting_date, 'YYYY-MM-DD') AS d, base_net_total::float8 AS v FROM purchase_receipts WHERE doc_status = 'Submitted' AND posting_date >= ${from}::date`,
    db.$queryRaw<{ d: string; v: number }[]>`SELECT to_char(posting_date, 'YYYY-MM-DD') AS d, base_net_total::float8 AS v FROM purchase_delivery_notes WHERE doc_status = 'Submitted' AND posting_date >= ${from}::date`,
    db.$queryRaw<{ item_code: string; q: number }[]>`
      SELECT b.item_code, b.projected_qty::float8 AS q FROM purchase_bins b JOIN purchase_items i ON i.code = b.item_code
      WHERE NOT i.disabled AND b.projected_qty < 0 ORDER BY b.projected_qty LIMIT 10`,
  ]);
  return {
    items, pendingMr, toBillPr, toBillDn, warehouses, stockValue: Number(stockValue[0]?.v ?? 0),
    bins: bins.map((b) => ({ warehouse: b.warehouse, isGroup: b.is_group, stockValue: Number(b.v) || 0 })),
    receipts: receipts.map((r) => ({ date: r.d, value: Number(r.v) || 0 })),
    deliveries: deliveries.map((r) => ({ date: r.d, value: Number(r.v) || 0 })),
    shortage: shortage.map((s) => ({ label: s.item_code, value: Number(s.q) || 0 })),
  };
}
