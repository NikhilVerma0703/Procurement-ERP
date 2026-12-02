// The Item form's stock side, as item.js and the item dashboard drew it (final comparison, 30-11-2026;
// docs/purchase/16): View › Stock Balance / Stock Ledger / Stock Projected Qty for a stock item, and for a
// template Item Variant Settings and Variant Details Report; Actions › Add / Edit Prices; the dashboard's
// "Stock Levels" (erpnext/stock/dashboard/item_dashboard.py and item_dashboard.js) and its connections
// (item_dashboard.py's transactions, those this module holds). Pure.

import { PURCHASE_PATHS } from "../../routes";

export interface MenuLink {
  label: string;
  href: string;
}

const q = (code: string) => encodeURIComponent(code);

/** item.js refresh: the View menu (Show Variants is ItemVariantActions' own). */
export function itemViewLinks(code: string, o: { isStockItem: boolean; isTemplate: boolean }): MenuLink[] {
  const out: MenuLink[] = [];
  if (o.isStockItem) {
    out.push(
      { label: "Stock Balance", href: `${PURCHASE_PATHS.stockBalance}?item_code=${q(code)}` },
      { label: "Stock Ledger", href: `${PURCHASE_PATHS.stockLedger}?item_code=${q(code)}` },
      { label: "Stock Projected Qty", href: `${PURCHASE_PATHS.stockProjectedQty}?item_code=${q(code)}` },
    );
  }
  if (o.isTemplate) {
    out.push(
      { label: "Item Variant Settings", href: PURCHASE_PATHS.itemVariantSettings },
      { label: "Variant Details Report", href: `${PURCHASE_PATHS.itemVariantDetails}?item=${q(code)}` },
    );
  }
  return out;
}

/** edit_prices_button: Actions › Add / Edit Prices (the Item Price list of this item). */
export const itemActionLinks = (code: string): MenuLink[] => [{ label: "Add / Edit Prices", href: `${PURCHASE_PATHS.itemPrices}?item_code=${q(code)}` }];

export interface DashboardBin {
  warehouse: string;
  actualQty: number;
  projectedQty: number;
  reservedQty: number;
  reservedQtyForProduction: number;
  reservedQtyForSubContract: number;
}

export interface StockLevel extends DashboardBin {
  totalReserved: number;
  /** Projected above actual (the bar's "waiting" part). */
  pendingQty: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * item_dashboard.py get_data (the Bins with any quantity, Actual Qty descending, 20 to a page; float precision
 * 3) and item_dashboard.js (total reserved, the quantity still to come, the bars' scale).
 */
export function stockLevels(bins: readonly DashboardBin[], pageLength = 20): { rows: StockLevel[]; maxCount: number; more: boolean } {
  const kept = bins
    .filter((b) => b.projectedQty !== 0 || b.reservedQty !== 0 || b.reservedQtyForProduction !== 0 || b.reservedQtyForSubContract !== 0 || b.actualQty !== 0)
    .map((b, i) => ({ b, i }))
    .sort((x, y) => y.b.actualQty - x.b.actualQty || x.i - y.i)
    .map(({ b }) => b);
  const rows = kept.slice(0, pageLength).map((b) => {
    const d = { ...b, actualQty: r3(b.actualQty), projectedQty: r3(b.projectedQty), reservedQty: r3(b.reservedQty), reservedQtyForProduction: r3(b.reservedQtyForProduction), reservedQtyForSubContract: r3(b.reservedQtyForSubContract) };
    const totalReserved = r3(d.reservedQty + d.reservedQtyForProduction + d.reservedQtyForSubContract);
    return { ...d, totalReserved, pendingQty: d.projectedQty > d.actualQty ? r3(d.projectedQty - d.actualQty) : 0 };
  });
  const maxCount = Math.max(0, ...rows.flatMap((d) => [d.actualQty, d.totalReserved, d.projectedQty]));
  return { rows, maxCount, more: kept.length > pageLength };
}

/** A bar's width as item_dashboard_list.html set it (cint of the percentage; 5 % at least for the reserved bar). */
export const barWidth = (value: number, maxCount: number, minimum = 0) => {
  const pct = maxCount ? Math.trunc((Math.abs(value) / maxCount) * 100) : 0;
  return pct || minimum;
};

/**
 * item_dashboard.py transactions this module holds. A count opens its list filtered to the item where the
 * list's own records carry the item (Item Price, Serial No, Batch); the others hold it on their rows, which
 * these lists do not filter on, so they show the count alone.
 */
export const ITEM_CONNECTIONS: readonly { group: string; label: string; path: string | null; param: string }[] = [
  { group: "Pricing", label: "Item Price", path: PURCHASE_PATHS.itemPrices, param: "item_code" },
  { group: "Buy", label: "Material Request", path: null, param: "item_code" },
  { group: "Buy", label: "Purchase Order", path: null, param: "item_code" },
  { group: "Buy", label: "Purchase Receipt", path: null, param: "item_code" },
  { group: "Sell", label: "Delivery Note", path: null, param: "item_code" },
  { group: "Traceability", label: "Serial No", path: PURCHASE_PATHS.serialNos, param: "item_code" },
  { group: "Traceability", label: "Batch", path: PURCHASE_PATHS.batches, param: "item" },
  { group: "Stock Movement", label: "Stock Entry", path: null, param: "item_code" },
  { group: "Stock Movement", label: "Stock Reconciliation", path: null, param: "item_code" },
];
