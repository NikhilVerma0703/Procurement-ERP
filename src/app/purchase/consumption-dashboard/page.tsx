import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { siteToday } from "@/lib/purchase/format";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { loadConsumptionDashboard } from "@/lib/purchase/stock/consumption-reports";

// Stock › Workspace › Consumption Dashboard (owner, 03-12-2026): the Consumables ERP's dashboard on the stock
// ledger — today's and this month's consumption value against last month, the departments and items that used
// most, the value per day over 30 days, and how long each item's stock lasts at its recent rate of use (the
// depletion forecast: red ≤ 7 days, amber ≤ 14, green beyond; out of stock first). Read-only.

export const metadata: Metadata = { title: "Consumption Dashboard" };
export const dynamic = "force-dynamic";

const money = (n: number) => `₹ ${Math.round(n).toLocaleString("en-IN")}`;
const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "green" }) {
  return (
    <div className={`po-card p-4 ${tone === "red" ? "border-red-300" : ""}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone === "red" ? "text-red-600" : "text-gray-900"}`}>{value}</div>
      {sub ? <div className={`mt-1 text-xs ${tone === "green" ? "text-green-700" : "text-gray-500"}`}>{sub}</div> : null}
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="text-sm">
          <div className="flex justify-between gap-3">
            <span className="truncate text-gray-700">{r.label}</span>
            <span className="shrink-0 tabular-nums text-gray-900">{money(r.value)}{r.note ? <span className="ml-2 text-xs text-gray-500">{r.note}</span> : null}</span>
          </div>
          <div className="mt-1 h-2 rounded bg-gray-100"><div className="h-2 rounded bg-brand" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export default async function ConsumptionDashboardPage() {
  await purchasePageGate("stock");
  const today = siteToday();
  const d = await loadConsumptionDashboard(today);
  const change = d.lastMonthValue > 0 ? ((d.monthValue - d.lastMonthValue) / d.lastMonthValue) * 100 : null;
  const maxDay = Math.max(1, ...d.daily.map((x) => x.amount));
  const badge = (days: number | null, stock: number) =>
    stock <= 0 ? ["Restock", "bg-gray-200 text-gray-800"] : days === null ? ["—", "bg-gray-100 text-gray-600"] : days <= 7 ? [`${days.toFixed(1)} days`, "bg-red-100 text-red-700"] : days <= 14 ? [`${days.toFixed(1)} days`, "bg-amber-100 text-amber-800"] : [days >= 90 ? "90+ days" : `${days.toFixed(0)} days`, "bg-green-100 text-green-800"];
  return (
    <>
      <PageHeader
        crumbs={["Stock", "Workspace"]}
        title="Consumption Dashboard"
        actions={
          <div className="flex gap-2">
            <Link className="po-btn-secondary" href={PURCHASE_PATHS.itemWiseConsumption}>Item-wise Consumption</Link>
            <Link className="po-btn-primary" href={PURCHASE_PATHS.stockConsumption}>+ Add Consumption</Link>
          </div>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Today's consumption" value={money(d.todayValue)} sub={`${d.todayEntries} entr${d.todayEntries === 1 ? "y" : "ies"} today`} />
        <Card label="This month" value={money(d.monthValue)} sub={change === null ? "no consumption last month" : `${change >= 0 ? "+" : ""}${change.toFixed(1)}% vs last month (${money(d.lastMonthValue)})`} />
        <Card label="Last month" value={money(d.lastMonthValue)} />
        <Card label="Used recently, now out of stock" value={String(d.outOfStock)} sub={d.outOfStock ? "items used in the last 30 days with no stock left" : "none"} tone={d.outOfStock ? "red" : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="po-card p-5">
          <h2 className="mb-3 text-base font-semibold text-gray-900">By department — this month</h2>
          {d.byDepartment.length ? <Bars rows={d.byDepartment.map((r) => ({ label: r.department, value: r.amount }))} /> : <p className="text-sm text-gray-500">No consumption this month.</p>}
          <Link className="mt-3 inline-block text-sm text-brand underline" href={PURCHASE_PATHS.departmentWiseConsumption}>Department-wise Consumption report</Link>
        </section>
        <section className="po-card p-5">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Top 10 items — this month</h2>
          {d.topItems.length ? <Bars rows={d.topItems.map((r) => ({ label: r.item_name, value: r.amount, note: `${qty(r.qty)} ${r.uom}` }))} /> : <p className="text-sm text-gray-500">No consumption this month.</p>}
        </section>
      </div>

      <section className="po-card mt-6 p-5">
        <h2 className="mb-3 text-base font-semibold text-gray-900">Consumption value per day — last 30 days</h2>
        {d.daily.length ? (
          <div className="flex h-40 items-end gap-1" role="img" aria-label="Consumption value per day">
            {d.daily.map((x) => (
              <div key={x.date} className="flex-1" title={`${x.date.slice(8, 10)}-${x.date.slice(5, 7)}: ${money(x.amount)}`}>
                <div className="rounded-t bg-brand/80" style={{ height: `${Math.max(2, (x.amount / maxDay) * 150)}px` }} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">No consumption in the last 30 days.</p>
        )}
      </section>

      <section className="po-card mt-6 p-5">
        <h2 className="text-base font-semibold text-gray-900">Stock depletion forecast</h2>
        <p className="mb-3 text-xs text-gray-500">Items used in the last 30 days: days of stock left at their average daily use (stock ÷ use per day). Red ≤ 7 days, amber ≤ 14, green beyond.</p>
        {d.forecast.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs text-gray-600">
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">Warehouse</th>
                  <th className="py-2 pr-3 text-right">In stock</th>
                  <th className="py-2 pr-3 text-right">Used per day</th>
                  <th className="py-2">Lasts</th>
                </tr>
              </thead>
              <tbody>
                {d.forecast.map((r) => {
                  const [text, cls] = badge(r.daysLeft, r.stock);
                  return (
                    <tr key={`${r.item_code}|${r.warehouse}`} className="border-b border-gray-100">
                      <td className="py-2 pr-3">{r.item_name}</td>
                      <td className="py-2 pr-3">{r.warehouse}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{qty(r.stock)} {r.uom}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{qty(r.perDay)} {r.uom}</td>
                      <td className="py-2"><span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{text}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Not enough consumption in the last 30 days to forecast.</p>
        )}
      </section>
    </>
  );
}
