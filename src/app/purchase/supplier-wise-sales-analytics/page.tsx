import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { loadSupplierWise } from "@/lib/purchase/buying/report-data";
import { dateParam, monthEnd, monthStart, one } from "@/lib/purchase/buying/report-params";
import { supplierWiseSalesAnalytics } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";
import { plainText } from "@/lib/purchase/stock/reports-more";

// Buying › Key Reports › Supplier-Wise Sales Analytics (the final Buying audit, 30-11-2026): ERPNext 14.92's report
// (buying/reports.ts supplierWiseSalesAnalytics) — what went out of stock in the dates (consumed, or delivered) of
// each stock item a receipt brought in, with its suppliers. Material Transfers are left out. It reads the stock
// ledger, so it is behind the Stock module's gate (its roles on the old site were Stock User and Accounts Manager).

export const metadata: Metadata = { title: "Supplier-Wise Sales Analytics" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "itemCode", label: "Item", kind: "text", width: 100, link: "item" },
  { key: "itemName", label: "Item Name", kind: "text", width: 100 },
  { key: "descriptionText", label: "Description", kind: "text", width: 150 },
  { key: "stockUom", label: "UOM", kind: "text", width: 90 },
  { key: "consumedQty", label: "Consumed Qty", kind: "float", width: 110 },
  { key: "consumedAmount", label: "Consumed Amount", kind: "currency", width: 130 },
  { key: "deliveredQty", label: "Delivered Qty", kind: "float", width: 110 },
  { key: "deliveredAmount", label: "Delivered Amount", kind: "currency", width: 130 },
  { key: "totalQty", label: "Total Qty", kind: "float", width: 110 },
  { key: "totalAmount", label: "Total Amount", kind: "currency", width: 130 },
  { key: "suppliers", label: "Supplier(s)", kind: "text", width: 250 },
];

export default async function SupplierWiseSalesAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("stock");
  const sp = await searchParams;
  const today = siteToday();
  const f = { supplier: one(sp.supplier), fromDate: dateParam(sp.from_date, monthStart(today)), toDate: dateParam(sp.to_date, monthEnd(today)) };
  const fields: ReportFilterField[] = [
    { name: "supplier", label: "Supplier", kind: "link", lookup: "supplier" },
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
  ];
  const { itemSuppliers, consumed, transfers } = await loadSupplierWise(f);
  const rows = supplierWiseSalesAnalytics(itemSuppliers, consumed, transfers, f.supplier);
  const hrefs = await itemHrefs(db, rows.map((r) => r.itemCode));
  const view = rows.map((r) => ({ ...r, descriptionText: plainText(r.description), itemHref: hrefs.get(r.itemCode) ?? null }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Key Reports"]} title="Supplier-Wise Sales Analytics" actions={<ReportMenu title="Supplier-Wise Sales Analytics" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportFilters fields={fields} values={{ supplier: f.supplier, from_date: f.fromDate, to_date: f.toDate }} />
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
