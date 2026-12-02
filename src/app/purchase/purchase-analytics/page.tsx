import type { Metadata } from "next";
import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { defaultBuyingCompany, loadAnalytics } from "@/lib/purchase/buying/report-data";
import { choice, dateParam, one } from "@/lib/purchase/buying/report-params";
import { fiscalYearOf, purchaseAnalytics, type AnalyticsRange, type AnalyticsTree } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Buying › Key Reports › Purchase Analytics (the final Buying audit, 30-11-2026; docs/purchase/16 §8): ERPNext
// 14.92's sales_analytics.Analytics run for the buying DocTypes (buying/reports.ts purchaseAnalytics). Its Based On
// default was Purchase Invoice, which is not entered here; the default here is Purchase Order, and Purchase Invoice
// is not offered. The group trees (Supplier Group, Item Group) are drawn indented, without a total row, as there.

export const metadata: Metadata = { title: "Purchase Analytics" };
export const dynamic = "force-dynamic";

const TREES = ["Supplier", "Supplier Group", "Item Group", "Item"] as const;
const DOCS = ["Purchase Order", "Purchase Receipt"] as const;
const VALUES = ["Value", "Quantity"] as const;
const RANGES = ["Monthly", "Weekly", "Quarterly", "Yearly"] as const;

export default async function PurchaseAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("view");
  const sp = await searchParams;
  const today = siteToday();
  const fy = fiscalYearOf(today);
  const f = {
    tree: choice(sp.tree_type, TREES) as AnalyticsTree,
    docType: choice(sp.doc_type, DOCS),
    value: choice(sp.value_quantity, VALUES),
    fromDate: dateParam(sp.from_date, fy.start),
    toDate: dateParam(sp.to_date, fy.end),
    company: one(sp.company) ?? (await defaultBuyingCompany()) ?? "",
    range: choice(sp.range, RANGES) as AnalyticsRange,
  };
  const fields: ReportFilterField[] = [
    { name: "tree_type", label: "Tree Type", kind: "select", options: TREES },
    { name: "doc_type", label: "based_on", kind: "select", options: DOCS },
    { name: "value_quantity", label: "Value Or Qty", kind: "select", options: VALUES },
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
    { name: "company", label: "Company", kind: "link", lookup: "company", required: true },
    { name: "range", label: "Range", kind: "select", options: RANGES },
  ];
  const ok = f.fromDate <= f.toDate;
  const { entries, groups } = ok ? await loadAnalytics(f) : { entries: [], groups: [] };
  const { periods, rows } = ok ? purchaseAnalytics(entries, { tree: f.tree, range: f.range, from: f.fromDate, to: f.toDate, groups }) : { periods: [], rows: [] };
  const tree = f.tree === "Supplier Group" || f.tree === "Item Group";
  const columns: ReportColumn[] = [
    { key: "entity", label: f.tree, kind: "text", width: 140, tree },
    ...(f.tree === "Supplier" || f.tree === "Item" ? [{ key: "entityName", label: `${f.tree} Name`, kind: "text" as const, width: 140 }] : []),
    ...(f.tree === "Item" ? [{ key: "stockUom", label: "UOM", kind: "text" as const, width: 100 }] : []),
    ...periods.map((p, i) => ({ key: `p${i}`, label: p, kind: "float" as const, width: 120 })),
    { key: "total", label: "Total", kind: "float", width: 120 },
  ];
  const view = rows.map((r) => ({ ...r, ...Object.fromEntries(r.values.map((v, i) => [`p${i}`, v])) }));
  const total = !tree && rows.length ? { ...Object.fromEntries(periods.map((_, i) => [`p${i}`, rows.reduce((a, r) => a + r.values[i], 0)])), total: rows.reduce((a, r) => a + r.total, 0) } : null;
  return (
    <>
      <PageHeader crumbs={["Buying", "Key Reports"]} title="Purchase Analytics" actions={<ReportMenu title="Purchase Analytics" columns={columns} rows={view} total={total} />} />
      <section className="po-card">
        <ReportFilters
          fields={fields}
          values={{
            tree_type: f.tree === "Supplier" ? null : f.tree, doc_type: f.docType === "Purchase Order" ? null : f.docType, value_quantity: f.value === "Value" ? null : f.value,
            from_date: f.fromDate, to_date: f.toDate, company: f.company, range: f.range === "Monthly" ? null : f.range,
          }}
        />
        {!ok && <p className="border-b border-gray-200 px-4 py-3 text-[13px] text-red-700">To Date cannot be before From Date.</p>}
        {rows.length > 0 && (
          <BuyingChart title={`${f.docType} ${f.value === "Value" ? "value" : "quantity"} by period`} type="line" labels={periods} series={[{ name: "Total", values: periods.map((_, i) => (tree ? rows.filter((r) => (r.indent ?? 0) === 0) : rows).reduce((a, r) => a + r.values[i], 0)) }]} />
        )}
        <ReportTable columns={columns} rows={view} total={total} />
      </section>
    </>
  );
}
