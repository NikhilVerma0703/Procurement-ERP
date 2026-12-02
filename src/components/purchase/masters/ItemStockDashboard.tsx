// The Item form's dashboard as the old one drew it (final comparison, 30-11-2026; docs/purchase/16): its
// connections (item_dashboard.py's transactions this module holds, with their counts) and, for a stock item,
// "Stock Levels" — each warehouse's actual, reserved and projected quantity as the old bars
// (erpnext/stock/dashboard/item_dashboard_list.html). The Move / Add buttons made Stock Entries from here;
// they are not offered (Stock Entry is entered on its own form). Server component.

import Link from "next/link";
import { Prisma } from "@prisma/client";
import { formatCount, formatFloat } from "@/lib/purchase/format";
import { barWidth, ITEM_CONNECTIONS, stockLevels } from "@/lib/purchase/masters/item/stock-dashboard";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";

/** item_dashboard.py's connection counts; a login without the Stock action is shown (and asked) the Purchase Order count alone. */
export async function connectionCounts(code: string, canStock: boolean): Promise<Record<string, number>> {
  const one = async (sql: Prisma.Sql) => Number((await db.$queryRaw<{ c: number }[]>(sql))[0]?.c ?? 0);
  if (!canStock) return { "Purchase Order": await one(Prisma.sql`SELECT COUNT(DISTINCT order_id)::int AS c FROM purchase_order_items WHERE item_code = ${code}`) };
  const [ip, mr, po, pr, dn, sn, bt, se, sr] = await Promise.all([
    one(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_item_prices WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT request_id)::int AS c FROM purchase_material_request_items WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT order_id)::int AS c FROM purchase_order_items WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT receipt_id)::int AS c FROM purchase_receipt_items WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT delivery_note_id)::int AS c FROM purchase_delivery_note_items WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_serial_nos WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(*)::int AS c FROM purchase_batches WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT entry_id)::int AS c FROM purchase_stock_entry_details WHERE item_code = ${code}`),
    one(Prisma.sql`SELECT COUNT(DISTINCT reconciliation_id)::int AS c FROM purchase_stock_reconciliation_items WHERE item_code = ${code}`),
  ]);
  return { "Item Price": ip, "Material Request": mr, "Purchase Order": po, "Purchase Receipt": pr, "Delivery Note": dn, "Serial No": sn, Batch: bt, "Stock Entry": se, "Stock Reconciliation": sr };
}

/**
 * `canStock`: the login has the Stock action. Without it (a buyer) only the Purchase Order count and a template's
 * variants are shown, as before: the rest opens Stock pages.
 */
export async function ItemStockDashboard({ code, isStockItem, isTemplate, variants, canStock }: { code: string; isStockItem: boolean; isTemplate: boolean; variants: number; canStock: boolean }) {
  const [counts, bins, warehouses] = await Promise.all([
    connectionCounts(code, canStock),
    isStockItem && canStock
      ? db.purchaseBin.findMany({
          where: { itemCode: code },
          select: { warehouseCode: true, actualQty: true, projectedQty: true, reservedQty: true, reservedQtyForProduction: true, reservedQtyForSubContract: true },
        })
      : Promise.resolve([]),
    db.purchaseWarehouse.findMany({ select: { id: true, code: true } }),
  ]);
  const whId = new Map(warehouses.map((w) => [w.code, w.id]));
  const levels = stockLevels(
    bins.map((b) => ({
      warehouse: b.warehouseCode, actualQty: Number(b.actualQty), projectedQty: Number(b.projectedQty), reservedQty: Number(b.reservedQty),
      reservedQtyForProduction: Number(b.reservedQtyForProduction), reservedQtyForSubContract: Number(b.reservedQtyForSubContract),
    })),
  );
  const shown = canStock ? ITEM_CONNECTIONS : ITEM_CONNECTIONS.filter((c) => c.label === "Purchase Order");
  const groups = [...new Set(shown.map((c) => c.group))];
  return (
    <div className="space-y-4 text-[13px]">
      {isStockItem && canStock && (
        <section aria-label="Stock Levels">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Stock Levels</h3>
          {levels.rows.length ? (
            <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
              {levels.rows.map((d) => (
                <li key={d.warehouse} className="grid grid-cols-12 items-center gap-2 px-3 py-2">
                  <span className="col-span-4 truncate">
                    {whId.get(d.warehouse) ? <Link className="hover:underline" href={docRecordPath(PURCHASE_PATHS.warehouses, whId.get(d.warehouse)!)}>{d.warehouse}</Link> : d.warehouse}
                  </span>
                  <span className="col-span-4 flex items-center gap-2" title="Reserved Qty">
                    <span className="w-14 text-right tabular-nums text-gray-600">{formatFloat(d.totalReserved)}</span>
                    <span className="h-2 flex-1 rounded bg-gray-100"><span className="block h-2 rounded bg-gray-300" style={{ width: `${barWidth(d.totalReserved, levels.maxCount, 5)}%` }} /></span>
                  </span>
                  <span className="col-span-4 flex items-center gap-2" title={`Actual Qty ${d.actualQty} / Waiting Qty ${d.pendingQty}`}>
                    <span className="w-24 text-right tabular-nums">{formatFloat(d.actualQty)}{d.pendingQty > 0 ? ` (${formatFloat(d.pendingQty)})` : ""}</span>
                    <span className="flex h-2 flex-1 rounded bg-gray-100">
                      <span className="block h-2 rounded-l bg-gray-600" style={{ width: `${barWidth(d.actualQty, levels.maxCount)}%` }} />
                      {d.pendingQty > 0 && <span className="block h-2 bg-gray-300" title="Projected Qty" style={{ width: `${barWidth(d.pendingQty, levels.maxCount)}%` }} />}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-500">No Stock Available Currently</p>
          )}
          {levels.more && <Link className="mt-1 inline-block text-xs text-gray-600 hover:underline" href={`${PURCHASE_PATHS.stockBalance}?item_code=${encodeURIComponent(code)}`}>More…</Link>}
        </section>
      )}
      <section aria-label="Connections" className="grid gap-3 sm:grid-cols-3">
        {groups.map((g) => (
          <div key={g}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{g}</h3>
            <ul className="space-y-1">
              {shown.filter((c) => c.group === g).map((c) => {
                const pill = <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{formatCount(counts[c.label] ?? 0)}</span>;
                return (
                  <li key={c.label} className="flex items-center gap-2">
                    {c.path ? <Link href={`${c.path}?${c.param}=${encodeURIComponent(code)}`} className="hover:underline">{c.label}</Link> : <span>{c.label}</span>}
                    {pill}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {isTemplate && (
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Variants</h3>
            <Link href={`${PURCHASE_PATHS.items}?variant_of=${encodeURIComponent(code)}`} className="hover:underline">Item</Link>{" "}
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{formatCount(variants)}</span>
          </div>
        )}
      </section>
    </div>
  );
}
