import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { defaultBuyingCompany, loadProcurementTracker } from "@/lib/purchase/buying/report-data";
import { dateParam, dmy, one } from "@/lib/purchase/buying/report-params";
import { fiscalYearOf, procurementTracker } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Buying › Key Reports › Procurement Tracker (the final Buying audit, 30-11-2026; docs/purchase/16 §8): ERPNext
// 14.92's report (buying/reports.ts procurementTracker) — each request row nothing was ordered against, then each PO
// row with the request it came from, its receipt's date and its cost. Actual Cost reads the purchase invoices, not
// entered here, so it is the PO amount, as the old report fell back to. Its date defaults are the fiscal year's.

export const metadata: Metadata = { title: "Procurement Tracker" };
export const dynamic = "force-dynamic";

export default async function ProcurementTrackerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("view");
  const sp = await searchParams;
  const fy = fiscalYearOf(siteToday());
  const f = {
    company: one(sp.company) ?? (await defaultBuyingCompany()),
    costCenter: one(sp.cost_center),
    project: one(sp.project),
    fromDate: dateParam(sp.from_date, fy.start),
    toDate: dateParam(sp.to_date, fy.end),
  };
  const fields: ReportFilterField[] = [
    { name: "company", label: "Company", kind: "link", lookup: "company" },
    { name: "cost_center", label: "Cost Center", kind: "link", lookup: "costCenter" },
    { name: "project", label: "Project", kind: "data" },
    { name: "from_date", label: "From Date", kind: "date" },
    { name: "to_date", label: "To Date", kind: "date" },
  ];
  const { mrRows, poRows, receiptDates } = await loadProcurementTracker(f);
  const rows = procurementTracker(mrRows, poRows, receiptDates);
  const columns: ReportColumn[] = [
    { key: "mrDate", label: "Material Request Date", kind: "text", width: 140 },
    { key: "materialRequestNo", label: "Material Request No", kind: "text", width: 140 },
    { key: "costCenter", label: "Cost Center", kind: "text", width: 140 },
    { key: "project", label: "Project", kind: "text", width: 140 },
    { key: "requestingSite", label: "Requesting Site", kind: "text", width: 140 },
    { key: "requestor", label: "Requestor", kind: "text", width: 140 },
    { key: "itemCode", label: "Item", kind: "text", width: 150 },
    { key: "quantity", label: "Quantity", kind: "float", width: 140 },
    { key: "unitOfMeasurement", label: "Unit of Measure", kind: "text", width: 140 },
    { key: "status", label: "Status", kind: "text", width: 140 },
    { key: "poDate", label: "Purchase Order Date", kind: "text", width: 140 },
    { key: "poName", label: "Purchase Order", kind: "text", width: 140 },
    { key: "supplier", label: "Supplier", kind: "text", width: 140 },
    { key: "estimatedCost", label: "Estimated Cost", kind: "float", width: 140 },
    { key: "actualCost", label: "Actual Cost", kind: "float", width: 140 },
    { key: "purchaseOrderAmt", label: "Purchase Order Amount", kind: "float", width: 140 },
    { key: "purchaseOrderAmtInCompanyCurrency", label: "Purchase Order Amount(Company Currency)", kind: "float", width: 140 },
    { key: "expectedDate", label: "Expected Delivery Date", kind: "text", width: 140 },
    { key: "actualDate", label: "Actual Delivery Date", kind: "text", width: 140 },
  ];
  const view = rows.map((r) => ({
    ...r, poName: r.purchaseOrder, mrDate: dmy(r.materialRequestDate), poDate: dmy(r.purchaseOrderDate), expectedDate: dmy(r.expectedDeliveryDate), actualDate: dmy(r.actualDeliveryDate),
  }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Key Reports"]} title="Procurement Tracker" actions={<ReportMenu title="Procurement Tracker" columns={columns} rows={view} />} />
      <section className="po-card">
        <ReportFilters fields={fields} values={{ company: f.company, cost_center: f.costCenter, project: f.project, from_date: f.fromDate, to_date: f.toDate }} />
        <ReportTable columns={columns} rows={view} />
      </section>
    </>
  );
}
