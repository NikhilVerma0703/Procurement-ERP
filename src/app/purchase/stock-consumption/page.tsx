import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ConsumptionForm } from "@/components/purchase/stock/ConsumptionForm";
import { formatDate, siteToday } from "@/lib/purchase/format";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { recentConsumption } from "@/lib/purchase/stock/consumption";

// Stock › Stock Transactions › Stock Consumption (owner, 03-12-2026): the quick entry of what a department used
// (lib/purchase/stock/consumption.ts), and the latest consumptions below it. Each is a submitted Material Issue,
// opened and cancelled on the Stock Entry screen.

export const metadata: Metadata = { title: "Stock Consumption" };
export const dynamic = "force-dynamic";

const DEFAULT_WAREHOUSE = "Stores - PESPL";
const fmtQty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const fmtMoney = (n: number) => `₹ ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function StockConsumptionPage() {
  await purchasePageGate("stock");
  const [rows, stores] = await Promise.all([
    recentConsumption(30),
    db.purchaseWarehouse.findUnique({ where: { code: DEFAULT_WAREHOUSE }, select: { code: true, disabled: true } }),
  ]);
  return (
    <>
      <PageHeader
        crumbs={["Stock", "Stock Transactions", "Stock Consumption"]}
        title="Stock Consumption"
        actions={<Link className="po-btn-secondary" href={`${PURCHASE_PATHS.stockEntries}?purpose=Material%20Issue`}>All Material Issues</Link>}
      />
      <ConsumptionForm today={siteToday()} defaultWarehouse={stores && !stores.disabled ? stores.code : null} />

      <section className="po-card mt-6 p-5">
        <h2 className="mb-3 text-base font-semibold text-gray-900">Latest consumption</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-gray-500">No consumption has been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs text-gray-600">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Entry</th>
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Items</th>
                  <th className="py-2 pr-3">Batch</th>
                  <th className="py-2 pr-3">Warehouse</th>
                  <th className="py-2 pr-3 text-right">Value</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`border-b border-gray-100 align-top ${r.status === "Cancelled" ? "text-gray-400 line-through" : ""}`}>
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDate(r.postingDate)}</td>
                    <td className="py-2 pr-3 whitespace-nowrap"><Link className="text-brand underline" href={docRecordPath(PURCHASE_PATHS.stockEntries, r.id)}>{r.number}</Link></td>
                    <td className="py-2 pr-3">{r.department}</td>
                    <td className="py-2 pr-3">
                      {r.lines.map((l, i) => (
                        <div key={i}>{l.itemName} · {fmtQty(l.qty)} {l.uom}</div>
                      ))}
                    </td>
                    <td className="py-2 pr-3">{r.batch}</td>
                    <td className="py-2 pr-3">{r.warehouse}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMoney(r.value)}</td>
                    <td className="py-2">{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
