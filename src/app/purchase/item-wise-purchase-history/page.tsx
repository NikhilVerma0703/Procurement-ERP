import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { loadItemWisePurchaseHistory } from "@/lib/purchase/buying/report-data";
import { dmy, one, optionalDate } from "@/lib/purchase/buying/report-params";
import { plainText } from "@/lib/purchase/stock/reports-more";
import { orderPath } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Buying › Other Reports › Item-wise Purchase History (the final Buying audit, 30-11-2026): the old query report —
// every submitted PO line, newest PO first. A query report had no filter bar, only the grid's own column filters;
// here Item, Supplier and the PO dates narrow it (the full history is 20,000 lines at most per page load).

export const metadata: Metadata = { title: "Item-wise Purchase History" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "item_code", label: "Item Code", kind: "text", width: 120, link: "item" },
  { key: "item_name", label: "Item Name", kind: "text", width: 120 },
  { key: "item_group", label: "Item Group", kind: "text", width: 120 },
  { key: "descriptionText", label: "Description", kind: "text", width: 150 },
  { key: "qty", label: "Qty", kind: "float", width: 100 },
  { key: "uom", label: "UOM", kind: "text", width: 80 },
  { key: "rate", label: "Rate", kind: "currency", width: 120 },
  { key: "amount", label: "Amount", kind: "currency", width: 120 },
  { key: "purchase_order", label: "Purchase Order", kind: "text", width: 120, link: "voucher" },
  { key: "dateText", label: "Transaction Date", kind: "text", width: 140 },
  { key: "supplier", label: "Supplier", kind: "text", width: 130 },
  { key: "supplier_name", label: "Supplier Name", kind: "text", width: 150 },
  { key: "project", label: "Project", kind: "text", width: 130 },
  { key: "received_qty", label: "Received Qty", kind: "float", width: 120 },
  { key: "company", label: "Company", kind: "text", width: 120 },
];

export default async function ItemWisePurchaseHistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("view");
  const sp = await searchParams;
  const f = { itemCode: one(sp.item_code), supplier: one(sp.supplier), fromDate: optionalDate(sp.from_date), toDate: optionalDate(sp.to_date) };
  const fields: ReportFilterField[] = [
    { name: "item_code", label: "Item Code", kind: "link", lookup: "stdItem" },
    { name: "supplier", label: "Supplier", kind: "link", lookup: "supplier" },
    { name: "from_date", label: "From Date", kind: "date" },
    { name: "to_date", label: "To Date", kind: "date" },
  ];
  const rows = await loadItemWisePurchaseHistory(f);
  const hrefs = await itemHrefs(db, rows.map((r) => r.item_code));
  const view = rows.map((r) => ({ ...r, descriptionText: plainText(r.description), dateText: dmy(r.transaction_date), itemHref: hrefs.get(r.item_code) ?? null, voucherHref: orderPath(r.po_id) }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Other Reports"]} title="Item-wise Purchase History" actions={<ReportMenu title="Item-wise Purchase History" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportFilters fields={fields} values={{ item_code: f.itemCode, supplier: f.supplier, from_date: f.fromDate, to_date: f.toDate }} />
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
