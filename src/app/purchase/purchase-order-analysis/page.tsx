import type { Metadata } from "next";
import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { defaultBuyingCompany, loadPoAnalysis } from "@/lib/purchase/buying/report-data";
import { addMonths, choice, dateParam, dmy, one } from "@/lib/purchase/buying/report-params";
import { purchaseOrderAnalysis } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { orderPath } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Buying › Key Reports › Purchase Order Analysis (the final Buying audit, 30-11-2026; docs/purchase/16 §8): ERPNext
// 14.92's report (buying/reports.ts purchaseOrderAnalysis). Billed Qty reads the purchase invoices' rows, which are
// not entered here, so it is 0, and Qty to Bill is the Qty; Billed Amount is each line's stored billed amount. Its
// Status was a multi-select; here one status at a time.

export const metadata: Metadata = { title: "Purchase Order Analysis" };
export const dynamic = "force-dynamic";

const STATUSES = ["", "To Bill", "To Receive", "To Receive and Bill", "Completed"] as const;

export default async function PurchaseOrderAnalysisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("view");
  const sp = await searchParams;
  const today = siteToday();
  const f = {
    company: one(sp.company) ?? (await defaultBuyingCompany()) ?? "",
    fromDate: dateParam(sp.from_date, addMonths(today, -1)),
    toDate: dateParam(sp.to_date, today),
    project: one(sp.project),
    purchaseOrder: one(sp.name),
    status: choice(sp.status, STATUSES),
    groupByPo: one(sp.group_by_po) === "1",
  };
  const fields: ReportFilterField[] = [
    { name: "company", label: "Company", kind: "link", lookup: "company", required: true },
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
    { name: "project", label: "Project", kind: "data" },
    { name: "name", label: "Purchase Order", kind: "data" },
    { name: "status", label: "Status", kind: "select", options: STATUSES },
    { name: "group_by_po", label: "Group by Purchase Order", kind: "check" },
  ];
  const refused = f.toDate < f.fromDate ? "To Date cannot be before From Date." : null;
  const input = refused ? [] : await loadPoAnalysis({ company: f.company, fromDate: f.fromDate, toDate: f.toDate, purchaseOrder: f.purchaseOrder, statuses: f.status ? [f.status] : [], project: f.project });
  const ids = new Map(input.map((r) => [r.purchaseOrder, r.poId]));
  const { rows, chart } = purchaseOrderAnalysis(input, { groupByPo: f.groupByPo });
  const hrefs = await itemHrefs(db, rows.map((r) => r.itemCode));
  const columns: ReportColumn[] = [
    { key: "dateText", label: "Date", kind: "text", width: 90 },
    { key: "requiredText", label: "Required By", kind: "text", width: 90 },
    { key: "poName", label: "Purchase Order", kind: "text", width: 160, link: "voucher" },
    { key: "status", label: "Status", kind: "text", width: 130 },
    { key: "supplier", label: "Supplier", kind: "text", width: 130 },
    { key: "project", label: "Project", kind: "text", width: 130 },
    ...(f.groupByPo ? [] : [{ key: "itemCode", label: "Item Code", kind: "text" as const, width: 100, link: "item" as const }]),
    { key: "qty", label: "Qty", kind: "float", width: 120 },
    { key: "receivedQty", label: "Received Qty", kind: "float", width: 120, tone: "in" },
    { key: "pendingQty", label: "Pending Qty", kind: "float", width: 80 },
    { key: "billedQty", label: "Billed Qty", kind: "float", width: 80 },
    { key: "qtyToBill", label: "Qty to Bill", kind: "float", width: 80 },
    { key: "amount", label: "Amount", kind: "currency", width: 110 },
    { key: "billedAmount", label: "Billed Amount", kind: "currency", width: 110, tone: "in" },
    { key: "pendingAmount", label: "Pending Amount", kind: "currency", width: 130 },
    { key: "receivedQtyAmount", label: "Received Qty Amount", kind: "currency", width: 130 },
    { key: "warehouse", label: "Warehouse", kind: "text", width: 100 },
    { key: "company", label: "Company", kind: "text", width: 100 },
  ];
  const view = rows.map((r) => ({
    ...r, poName: r.purchaseOrder, dateText: dmy(r.date), requiredText: dmy(r.requiredDate), voucherHref: ids.get(r.purchaseOrder) ? orderPath(ids.get(r.purchaseOrder)!) : null,
    itemHref: f.groupByPo ? null : hrefs.get(r.itemCode) ?? null,
  }));
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const total = rows.length
    ? Object.fromEntries((["qty", "receivedQty", "pendingQty", "billedQty", "qtyToBill", "amount", "billedAmount", "pendingAmount", "receivedQtyAmount"] as const).map((k) => [k, sum(k)]))
    : null;
  return (
    <>
      <PageHeader crumbs={["Buying", "Key Reports"]} title="Purchase Order Analysis" actions={<ReportMenu title="Purchase Order Analysis" columns={columns} rows={view} total={total} />} />
      <section className="po-card">
        <ReportFilters
          fields={fields}
          values={{ company: f.company, from_date: f.fromDate, to_date: f.toDate, project: f.project, name: f.purchaseOrder, status: f.status || null, group_by_po: f.groupByPo ? "1" : null }}
        />
        {refused && <p className="border-b border-gray-200 px-4 py-3 text-[13px] text-red-700">{refused}</p>}
        {chart && <BuyingChart title="Purchase Order Analysis" type="donut" labels={chart.labels} series={[{ name: "Amount", values: chart.values }]} />}
        <ReportTable columns={columns} rows={view} total={total} />
      </section>
    </>
  );
}
