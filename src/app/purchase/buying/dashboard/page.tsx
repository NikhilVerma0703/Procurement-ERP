import type { Metadata } from "next";
import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { defaultBuyingCompany } from "@/lib/purchase/buying/report-data";
import { materialRequestAnalysis, numberCards, poAnalysisChart, poTrendsChart, topSuppliersChart } from "@/lib/purchase/buying/workspace-data";
import { formatCurrency, formatNumber, siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// The old Buying dashboard (the final Buying audit, 30-11-2026; docs/purchase/16 §1.1), the workspace's "Dashboard"
// shortcut: its number cards (Active Suppliers, Purchase Orders to Bill, Purchase Orders to Receive, Annual Purchase)
// and its charts (Purchase Order Trends, Material Request Analysis, Purchase Order Analysis, Top Suppliers), each as
// the backup's tabNumber Card / tabDashboard Chart defined it (lib/purchase/buying/workspace-data.ts).

export const metadata: Metadata = { title: "Buying Dashboard" };
export const dynamic = "force-dynamic";

export default async function BuyingDashboardPage() {
  await purchasePageGate("view");
  const today = siteToday();
  const company = (await defaultBuyingCompany()) ?? "";
  const [n, trend, mr, poa, top] = await Promise.all([
    numberCards(company, today), poTrendsChart(company, today), materialRequestAnalysis(today), poAnalysisChart(company, today), topSuppliersChart(company, today),
  ]);
  const cards = [
    { label: "Active Suppliers", value: formatNumber(n.activeSuppliers, 0) },
    { label: "Purchase Orders to Bill", value: formatNumber(n.ordersToBill, 0) },
    { label: "Purchase Orders to Receive", value: formatNumber(n.ordersToReceive, 0) },
    { label: "Annual Purchase", value: formatCurrency(n.annualPurchase, { symbol: "₹" }) },
  ];
  return (
    <>
      <PageHeader crumbs={["Buying"]} title="Buying Dashboard" />
      <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Number cards">
        {cards.map((c) => (
          <div key={c.label} className="po-card px-4 py-3">
            <div className="text-[12px] text-gray-500">{c.label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{c.value}</div>
          </div>
        ))}
      </section>
      <section className="po-card mb-4"><BuyingChart title="Purchase Order Trends" type="line" labels={trend.labels} series={[{ name: "Monthly Purchase Value", values: trend.values }]} /></section>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="po-card">
          {mr.labels.length ? <BuyingChart title="Material Request Analysis" type="donut" labels={mr.labels} series={[{ name: "Count", values: mr.values }]} /> : <p className="p-4 text-[13px] text-gray-500">Material Request Analysis: no Purchase requests last quarter.</p>}
        </section>
        <section className="po-card">
          {poa ? <BuyingChart title="Purchase Order Analysis" type="donut" labels={poa.labels} series={[{ name: "Amount", values: poa.values }]} /> : <p className="p-4 text-[13px] text-gray-500">Purchase Order Analysis: no submitted PO in the last month.</p>}
        </section>
      </div>
      <section className="po-card"><BuyingChart title="Top Suppliers" type="bar" labels={top.labels} series={[{ name: "Total(Amt)", values: top.values }]} /></section>
    </>
  );
}
