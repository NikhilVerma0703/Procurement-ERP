// The old Stock workspace's own page (final comparison, 30-11-2026; docs/purchase/16): its shortcuts with
// their counts (tabWorkspace Shortcut: Item "Available", Material Request "Pending", Purchase Receipt and
// Delivery Note "To Bill"), its dashboard "Stock" — three number cards and five charts (tabDashboard Chart):
// Warehouse wise Stock Value (erpnext/stock/dashboard_chart_source), Purchase Receipt Trends and Delivery Trends
// (Sum of base_net_total, submitted, monthly over the last year), Oldest Items (Stock Ageing's chart) and Item
// Shortage Summary (the Item Shortage Report's chart) — and its cards, which the sidebar lists. Pure.

export interface MonthBucket {
  label: string;
  /** YYYY-MM */
  month: string;
  value: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The "Last Year" timespan's from date: a year before today (add_to_date(years=-1)). */
export function lastYearFrom(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** A Sum chart over time, Monthly, Last Year: one bar per month from a year ago to this month ("Nov 2025"). */
export function monthlyBuckets(rows: readonly { date: string; value: number }[], today: string): MonthBucket[] {
  const from = lastYearFrom(today);
  const out: MonthBucket[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  const endKey = today.slice(0, 7);
  for (let guard = 0; guard < 14; guard++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push({ label: `${MONTHS[m - 1]} ${y}`, month: key, value: 0 });
    if (key === endKey) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const at = new Map(out.map((b) => [b.month, b]));
  for (const r of rows) {
    if (r.date < from || r.date > today) continue;
    const b = at.get(r.date.slice(0, 7));
    if (b) b.value += r.value;
  }
  return out;
}

/** warehouse_wise_stock_value: the ten non-group warehouses holding the most stock value. */
export function warehouseWiseStockValue(bins: readonly { warehouse: string; isGroup: boolean; stockValue: number }[]): { label: string; value: number }[] {
  const sums = new Map<string, number>();
  for (const b of bins) if (!b.isGroup && b.stockValue > 0) sums.set(b.warehouse, (sums.get(b.warehouse) ?? 0) + b.stockValue);
  return [...sums].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10);
}
