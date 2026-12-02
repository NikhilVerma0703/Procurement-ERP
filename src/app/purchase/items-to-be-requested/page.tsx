import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { loadItemsToBeRequested } from "@/lib/purchase/buying/report-data";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Buying › Other Reports › Items To Be Requested (the final Buying audit, 30-11-2026): the old query report — every
// item and warehouse whose projected quantity is below zero, lowest first. It had no filters.

export const metadata: Metadata = { title: "Items To Be Requested" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "item_code", label: "Item", kind: "text", width: 120, link: "item" },
  { key: "warehouse", label: "Warehouse", kind: "text", width: 120 },
  { key: "actual_qty", label: "Actual", kind: "float", width: 90 },
  { key: "indented_qty", label: "Requested", kind: "float", width: 90 },
  { key: "reserved_qty", label: "Reserved", kind: "float", width: 90 },
  { key: "ordered_qty", label: "Ordered", kind: "float", width: 90 },
  { key: "projected_qty", label: "Projected", kind: "float", width: 90 },
];

export default async function ItemsToBeRequestedPage() {
  await purchasePageGate("view");
  const rows = await loadItemsToBeRequested();
  const hrefs = await itemHrefs(db, rows.map((r) => r.item_code));
  const view = rows.map((r) => ({ ...r, itemHref: hrefs.get(r.item_code) ?? null }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Other Reports"]} title="Items To Be Requested" actions={<ReportMenu title="Items To Be Requested" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
