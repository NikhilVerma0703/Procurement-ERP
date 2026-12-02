import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { formatCount, formatCurrency, formatFloat, siteToday } from "@/lib/purchase/format";
import { PURCHASE_MODULES, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { monthlyBuckets, warehouseWiseStockValue } from "@/lib/purchase/stock/stock-workspace";
import { loadStockWorkspace } from "@/lib/purchase/stock/stock-workspace-data";

// The old Stock workspace (final comparison, 30-11-2026; docs/purchase/16): its shortcuts and their counts, the
// "Stock" dashboard (three number cards, the charts) and its cards of links (stock/stock-workspace.ts). Read only.
// Oldest Items was Stock Ageing's chart: it is drawn on the Stock Ageing report (one click away), not worked out
// again here on every visit.

export const metadata: Metadata = { title: "Stock" };
export const dynamic = "force-dynamic";

function Bars({ rows, money }: { rows: { label: string; value: number }[]; money?: boolean }) {
  const max = Math.max(0, ...rows.map((r) => Math.abs(r.value)));
  if (!rows.length) return <p className="text-[13px] text-gray-500">No data</p>;
  return (
    <ul className="space-y-1 text-[12px]">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-12 items-center gap-2">
          <span className="col-span-4 truncate text-gray-700" title={r.label}>{r.label}</span>
          <span className="col-span-5 h-2 rounded bg-gray-100"><span className="block h-2 rounded bg-pacific-dark/70" style={{ width: `${max ? Math.round((Math.abs(r.value) / max) * 100) : 0}%` }} /></span>
          <span className="col-span-3 text-right tabular-nums text-gray-600">{money ? formatCurrency(r.value, { symbol: "₹" }) : formatFloat(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function StockWorkspacePage() {
  await purchasePageGate("stock");
  const today = siteToday();
  const { items, pendingMr, toBillPr, toBillDn, warehouses, stockValue, bins, receipts, deliveries, shortage } = await loadStockWorkspace(db, today);
  const shortcuts = [
    { label: "Item", href: PURCHASE_PATHS.items, badge: `${formatCount(items)} Available` },
    { label: "Material Request", href: `${PURCHASE_PATHS.materialRequests}?status=Pending`, badge: `${formatCount(pendingMr)} Pending` },
    { label: "Stock Entry", href: PURCHASE_PATHS.stockEntries, badge: null },
    { label: "Purchase Receipt", href: `${PURCHASE_PATHS.receipts}?status=To%20Bill`, badge: `${formatCount(toBillPr)} To Bill` },
    { label: "Delivery Note", href: `${PURCHASE_PATHS.deliveryNotes}?status=To%20Bill`, badge: `${formatCount(toBillDn)} To Bill` },
    { label: "Stock Ledger", href: PURCHASE_PATHS.stockLedger, badge: null },
    { label: "Stock Balance", href: PURCHASE_PATHS.stockBalance, badge: null },
    { label: "Dashboard", href: "#dashboard", badge: null },
  ];
  const stock = PURCHASE_MODULES.find((m) => m.key === "stock")!;
  return (
    <>
      <PageHeader crumbs={["Stock"]} title="Stock" />
      <section className="po-card mb-4 p-4" aria-label="Your Shortcuts">
        <h2 className="mb-3 text-sm font-semibold text-gray-800">Your Shortcuts</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {shortcuts.map((s) => (
            <Link key={s.label} href={s.href} className="flex items-center justify-between rounded-md border border-gray-200 px-3 py-2 text-[13px] hover:bg-gray-50">
              <span className="font-medium text-gray-800">{s.label}</span>
              {s.badge ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{s.badge}</span> : null}
            </Link>
          ))}
        </div>
      </section>
      <section id="dashboard" className="mb-4 space-y-4" aria-label="Stock Dashboard">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { label: "Total Active Items", value: formatCount(items) },
            { label: "Total Warehouses", value: formatCount(warehouses) },
            { label: "Total Stock Value", value: formatCurrency(stockValue, { symbol: "₹" }) },
          ].map((c) => (
            <div key={c.label} className="po-card p-4">
              <p className="text-xs text-gray-500">{c.label}</p>
              <p className="mt-1 text-xl font-semibold text-gray-900">{c.value}</p>
            </div>
          ))}
        </div>
        <div className="po-card p-4">
          <h3 className="mb-2 text-sm font-semibold text-gray-800">Warehouse wise Stock Value</h3>
          <Bars money rows={warehouseWiseStockValue(bins)} />
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="po-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-800">Purchase Receipt Trends</h3>
            <Bars money rows={monthlyBuckets(receipts, today)} />
          </div>
          <div className="po-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-800">Delivery Trends</h3>
            <Bars money rows={monthlyBuckets(deliveries, today)} />
          </div>
          <div className="po-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-800">Oldest Items</h3>
            <p className="text-[13px] text-gray-600">Stock Ageing&apos;s chart of the ten oldest items: <Link className="underline" href={PURCHASE_PATHS.stockAgeing}>open Stock Ageing</Link>.</p>
          </div>
          <div className="po-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-800">Item Shortage Summary</h3>
            <Bars rows={shortage} />
          </div>
        </div>
      </section>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Reports & Masters">
        {stock.groups.filter((g) => g.label !== "Workspace").map((g) => (
          <div key={g.label ?? ""} className="po-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-800">{g.label}</h3>
            <ul className="space-y-1 text-[13px]">
              {g.rows.map((r) => <li key={r.href}><Link href={r.href} className="text-gray-700 hover:underline">{r.label}</Link></li>)}
            </ul>
          </div>
        ))}
      </section>
    </>
  );
}
