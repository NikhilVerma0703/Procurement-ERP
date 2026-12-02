// Quick Stock Balance (Stock › Tools; final audit, 30-11-2026, docs/purchase/16): ERPNext 14.92.14's single
// DocType of that name — a tool, never saved (frm.disable_save) — and its get_stock_item_details: for a Warehouse
// and a Date, an item (or its barcode) gives its Qty (get_stock_balance: the stock at that date, now's time) and
// Value (get_stock_value_on: the item's stock value at the end of that date in the warehouse and the warehouses
// under it). The old site held no Item Barcode, so every barcode answers "Invalid Barcode…", as it did there.
// Server-only.
import "server-only";
import { flt } from "../calc/pymath";
import { SITE_PRECISION } from "../calc/settings";
import { db } from "../server/db";
import { stockBalanceAt } from "./stock-reconciliation";

export interface QuickStockBalance {
  item: string;
  itemName: string;
  itemDescription: string;
  image: string;
  barcodes: string[];
  qty: number;
  value: number;
}

export async function quickStockBalance(args: { warehouse: string; date: string; item?: string; barcode?: string }): Promise<{ ok: true; value: QuickStockBalance } | { ok: false; error: string }> {
  if (!args.warehouse || !args.date) return { ok: false, error: "Please enter Warehouse and Date" };
  if (args.barcode && !args.item) return { ok: false, error: "Invalid Barcode. There is no Item attached to this barcode." };
  const item = await db.purchaseItem.findUnique({ where: { code: args.item ?? "" }, select: { code: true, itemName: true, description: true, image: true } });
  if (!item) return { ok: false, error: `Could not find Item Code: ${args.item ?? ""}` };
  const now = new Date(Date.now() + 330 * 60_000).toISOString().slice(11, 19);
  const qty = (await stockBalanceAt(db, item.code, args.warehouse, args.date, now)).qty;
  // get_stock_value_on: the latest entry of the date per warehouse (this one and those under it), its stock value.
  const end = new Date(`${args.date}T18:29:59.999Z`); // 23:59:59.999 IST
  const [v] = await db.$queryRaw<{ value: number | null }[]>`
    WITH RECURSIVE t AS (SELECT code FROM purchase_warehouses WHERE code = ${args.warehouse}
      UNION SELECT w.code FROM purchase_warehouses w JOIN t ON w.parent_code = t.code)
    SELECT SUM(x.stock_value)::float8 AS value FROM (
      SELECT DISTINCT ON (warehouse_code) stock_value FROM purchase_stock_ledger_entries
      WHERE item_code = ${item.code} AND warehouse_code IN (SELECT code FROM t) AND NOT is_cancelled AND doc_status <> 'Cancelled' AND posting_date_time <= ${end}
      ORDER BY warehouse_code, posting_date_time DESC, created_at DESC, erpnext_name DESC) x`;
  return {
    ok: true,
    value: { item: item.code, itemName: item.itemName, itemDescription: item.description ?? "", image: item.image ?? "", barcodes: [], qty, value: flt(v?.value ?? 0, SITE_PRECISION.currency) },
  };
}
