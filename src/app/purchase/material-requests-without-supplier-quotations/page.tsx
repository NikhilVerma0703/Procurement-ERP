import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { purchaseCan } from "@/lib/purchase/access";
import { loadRequestsWithoutQuotations } from "@/lib/purchase/buying/report-data";
import { dmy } from "@/lib/purchase/buying/report-params";
import { plainText } from "@/lib/purchase/stock/reports-more";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Buying › Other Reports › Material Requests for which Supplier Quotations are not created (the final Buying audit,
// 30-11-2026): the old query report. No Supplier Quotation was ever made (on the old site or here), so it lists every
// submitted Purchase request row not Stopped, oldest first, as the old one did.

export const metadata: Metadata = { title: "Material Requests for which Supplier Quotations are not created" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "material_request", label: "Material Request", kind: "text", width: 120, link: "voucher" },
  { key: "dateText", label: "Date", kind: "text", width: 100 },
  { key: "item_code", label: "Item Code", kind: "text", width: 120, link: "item" },
  { key: "qty", label: "Qty", kind: "float", width: 100 },
  { key: "item_name", label: "Item Name", kind: "text", width: 150 },
  { key: "descriptionText", label: "Description", kind: "text", width: 200 },
  { key: "company", label: "Company", kind: "text", width: 120 },
];

export default async function RequestsWithoutQuotationsPage() {
  const gate = await purchasePageGate("view");
  const rows = await loadRequestsWithoutQuotations();
  const hrefs = await itemHrefs(db, rows.map((r) => r.item_code));
  const stock = purchaseCan(gate.user, "stock");
  const view = rows.map((r) => ({
    ...r, dateText: dmy(r.date), descriptionText: plainText(r.description), itemHref: hrefs.get(r.item_code) ?? null,
    voucherHref: stock ? docRecordPath(PURCHASE_PATHS.materialRequests, r.mr_id) : null,
  }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Other Reports"]} title="Material Requests for which Supplier Quotations are not created" actions={<ReportMenu title="Material Requests for which Supplier Quotations are not created" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
