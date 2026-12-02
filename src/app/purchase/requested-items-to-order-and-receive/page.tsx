import type { Metadata } from "next";
import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { defaultBuyingCompany, loadRequestedItems } from "@/lib/purchase/buying/report-data";
import { addMonths, dateParam, dmy, one } from "@/lib/purchase/buying/report-params";
import { requestedItemsToOrderAndReceive } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { purchaseCan } from "@/lib/purchase/access";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Buying › Key Reports › Items to Order and Receive ("Requested Items to Order and Receive"; the final Buying audit,
// 30-11-2026): ERPNext 14.92's report over the Purchase requests not yet fully received (buying/reports.ts), its
// chart of the first 30 items' quantities. A request opens its page for the logins that have the Stock module.

export const metadata: Metadata = { title: "Requested Items to Order and Receive" };
export const dynamic = "force-dynamic";

export default async function RequestedItemsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await purchasePageGate("view");
  const sp = await searchParams;
  const today = siteToday();
  const f = {
    company: one(sp.company) ?? (await defaultBuyingCompany()) ?? "",
    fromDate: dateParam(sp.from_date, addMonths(today, -1)),
    toDate: dateParam(sp.to_date, today),
    materialRequest: one(sp.material_request),
    itemCode: one(sp.item_code),
    groupByMr: one(sp.group_by_mr) === "1",
  };
  const fields: ReportFilterField[] = [
    { name: "company", label: "Company", kind: "link", lookup: "company", required: true },
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
    { name: "material_request", label: "Material Request", kind: "data" },
    { name: "item_code", label: "Item", kind: "link", lookup: "stdItem" },
    { name: "group_by_mr", label: "Group by Material Request", kind: "check" },
  ];
  const refused = f.toDate < f.fromDate ? "To Date cannot be before From Date." : null;
  const input = refused ? [] : await loadRequestedItems(f);
  const ids = new Map(input.map((r) => [r.materialRequest, r.mrId]));
  const { rows, chart } = requestedItemsToOrderAndReceive(input, { groupByMr: f.groupByMr });
  const hrefs = await itemHrefs(db, rows.map((r) => r.itemCode));
  const stock = purchaseCan(gate.user, "stock");
  const columns: ReportColumn[] = [
    { key: "materialRequest", label: "Material Request", kind: "text", width: 150, link: "voucher" },
    { key: "dateText", label: "Date", kind: "text", width: 90 },
    { key: "requiredText", label: "Required By", kind: "text", width: 100 },
    ...(f.groupByMr
      ? []
      : ([
          { key: "itemCode", label: "Item Code", kind: "text", width: 100, link: "item" },
          { key: "itemName", label: "Item Name", kind: "text", width: 100 },
          { key: "description", label: "Description", kind: "text", width: 200 },
          { key: "uom", label: "UOM", kind: "text", width: 100 },
          { key: "stockUom", label: "Stock UOM", kind: "text", width: 100 },
        ] as ReportColumn[])),
    { key: "qty", label: "Qty", kind: "float", width: 140 },
    { key: "stockQty", label: "Qty in Stock UOM", kind: "float", width: 140 },
    { key: "orderedQty", label: "Ordered Qty", kind: "float", width: 120, tone: "in" },
    { key: "receivedQty", label: "Received Qty", kind: "float", width: 120, tone: "in" },
    { key: "qtyToReceive", label: "Qty to Receive", kind: "float", width: 120 },
    { key: "qtyToOrder", label: "Qty to Order", kind: "float", width: 120 },
    { key: "company", label: "Company", kind: "text", width: 100 },
  ];
  const view = rows.map((r) => ({
    ...r, dateText: dmy(r.date), requiredText: dmy(r.requiredDate),
    voucherHref: stock && ids.get(r.materialRequest) ? docRecordPath(PURCHASE_PATHS.materialRequests, ids.get(r.materialRequest)!) : null,
    itemHref: hrefs.get(r.itemCode) ?? null,
  }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Key Reports"]} title="Requested Items to Order and Receive" actions={<ReportMenu title="Requested Items to Order and Receive" columns={columns} rows={view} />} />
      <section className="po-card">
        <ReportFilters
          fields={fields}
          values={{ company: f.company, from_date: f.fromDate, to_date: f.toDate, material_request: f.materialRequest, item_code: f.itemCode, group_by_mr: f.groupByMr ? "1" : null }}
        />
        {refused && <p className="border-b border-gray-200 px-4 py-3 text-[13px] text-red-700">{refused}</p>}
        {chart && <BuyingChart title="Requested Items to Order and Receive" type="stacked" labels={chart.labels} series={chart.datasets} />}
        <ReportTable columns={columns} rows={view} />
      </section>
    </>
  );
}
