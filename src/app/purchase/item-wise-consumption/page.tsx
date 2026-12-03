import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { dateParam, dmy, one } from "@/lib/purchase/buying/report-params";
import { siteToday } from "@/lib/purchase/format";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { loadConsumptionLines } from "@/lib/purchase/stock/consumption-reports";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Stock › Stock Reports › Item-wise Consumption (owner, 03-12-2026; the Consumables ERP's item-wise consumption
// history, on the stock ledger): every submitted Material Issue line, newest first, with who used it and its value.
// Default: the current month.

export const metadata: Metadata = { title: "Item-wise Consumption" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "dateText", label: "Date", kind: "text", width: 100 },
  { key: "stock_entry", label: "Stock Entry", kind: "text", width: 150, link: "voucher" },
  { key: "department", label: "Department", kind: "text", width: 130 },
  { key: "item_code", label: "Item Code", kind: "text", width: 160, link: "item" },
  { key: "item_name", label: "Item Name", kind: "text", width: 180 },
  { key: "qty", label: "Qty", kind: "float", width: 100, tone: "out" },
  { key: "uom", label: "UOM", kind: "text", width: 70 },
  { key: "rate", label: "Valuation Rate", kind: "currency", width: 120 },
  { key: "amount", label: "Amount", kind: "currency", width: 120 },
  { key: "warehouse", label: "Warehouse", kind: "text", width: 160 },
  { key: "batch", label: "For Batch", kind: "text", width: 100 },
  { key: "station", label: "Station", kind: "text", width: 100 },
  { key: "used_by", label: "Used By", kind: "text", width: 120 },
  { key: "item_group", label: "Item Group", kind: "text", width: 130 },
];

export default async function ItemWiseConsumptionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("stock");
  const sp = await searchParams;
  const today = siteToday();
  const f = {
    fromDate: dateParam(sp.from_date, `${today.slice(0, 8)}01`), toDate: dateParam(sp.to_date, today),
    itemCode: one(sp.item_code), department: one(sp.department), warehouse: one(sp.warehouse), batch: one(sp.batch), itemGroup: one(sp.item_group),
  };
  const fields: ReportFilterField[] = [
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
    { name: "item_code", label: "Item", kind: "link", lookup: "stdItem" },
    { name: "item_group", label: "Item Group", kind: "link", lookup: "itemGroup" },
    { name: "department", label: "Department", kind: "link", lookup: "consumptionDepartment" },
    { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" },
    { name: "batch", label: "For Batch", kind: "data" },
  ];
  const rows = await loadConsumptionLines(f);
  const hrefs = await itemHrefs(db, rows.map((r) => r.item_code));
  const view = rows.map((r) => ({ ...r, dateText: dmy(r.posting_date), itemHref: hrefs.get(r.item_code) ?? null, voucherHref: docRecordPath(PURCHASE_PATHS.stockEntries, r.entry_id) }));
  return (
    <>
      <PageHeader crumbs={["Stock", "Stock Reports"]} title="Item-wise Consumption" actions={<ReportMenu title="Item-wise Consumption" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportFilters
          fields={fields}
          values={{ from_date: f.fromDate, to_date: f.toDate, item_code: f.itemCode, item_group: f.itemGroup, department: f.department, warehouse: f.warehouse, batch: f.batch }}
        />
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
