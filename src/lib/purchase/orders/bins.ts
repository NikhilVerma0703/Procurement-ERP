// ERP merge review, 25 Nov 2026 (G): a PO's Bins after its workflow actions. ERPNext's
// PurchaseOrder.on_submit, on_cancel and update_status (Close, Hold, Resume, Re-open) and
// update_child_qty_rate (Update Items) each ran update_ordered_qty: for every row of a stock item
// with a warehouse that the supplier does not deliver, the Bin's ordered qty from the open POs
// (get_ordered_qty), and its projected qty with it; get_bin made a Bin when there was none. Here the
// Bins were refreshed only by the stock postings (stock/stock-post.ts, stock/receipt-submit.ts), so
// Stock Projected Qty and Stock Summary went stale after a PO action. The same refreshBin, under the
// same lock (stock-post.ts lockLedger, which onOrder takes before the PO row). Server-only; runs in
// the caller's transaction.
import "server-only";
import { Prisma } from "@prisma/client";
import { siteDateTime } from "../doc/store";
import { refreshBin } from "../stock/stock-post";

type Tx = Prisma.TransactionClient;

export interface BinPair {
  itemCode: string;
  warehouse: string;
}

/**
 * The (item, warehouse) pairs a PO's rows name, as update_ordered_qty listed them: a stock item, a
 * warehouse, not delivered by the supplier. A row without them names none.
 */
export async function orderBinPairs(tx: Tx, orderId: string): Promise<BinPair[]> {
  const rows = await tx.$queryRaw<{ item_code: string; warehouse: string }[]>`
    SELECT DISTINCT i.item_code, w.code AS warehouse
    FROM purchase_order_items i
    JOIN purchase_items it ON it.id = i.item_id
    JOIN purchase_warehouses w ON w.id = i.warehouse_id
    WHERE i.order_id = ${orderId} AND it.is_stock_item AND NOT i.delivered_by_supplier
    ORDER BY 1, 2`;
  return rows.map((r) => ({ itemCode: r.item_code, warehouse: r.warehouse }));
}

/** Refresh each pair's Bin once (the pairs before a change and after it, for Update Items). */
export async function refreshOrderBins(tx: Tx, pairs: BinPair[], by: string): Promise<void> {
  const seen = new Set<string>();
  const stamp = siteDateTime(new Date());
  for (const p of pairs) {
    const key = `${p.itemCode}\u0000${p.warehouse}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await refreshBin(tx, p.itemCode, p.warehouse, { email: by, stamp }, { ordersOnly: true });
  }
}
