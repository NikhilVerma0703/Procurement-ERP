import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { dateParam, dmy, one } from "@/lib/purchase/buying/report-params";
import { siteToday } from "@/lib/purchase/format";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { loadConsumptionByDepartment } from "@/lib/purchase/stock/consumption-reports";
import { itemHrefs } from "@/lib/purchase/stock/report-items";

// Stock › Stock Reports › Department-wise Consumption (owner, 03-12-2026; the Consumables ERP's department view):
// per department, each item it used in the period — quantity, value, how many entries, first and last day — with a
// subtotal row per department. Default: the current month.

export const metadata: Metadata = { title: "Department-wise Consumption" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "department", label: "Department", kind: "text", width: 160, tree: true },
  { key: "item_code", label: "Item Code", kind: "text", width: 160, link: "item" },
  { key: "item_name", label: "Item Name", kind: "text", width: 180 },
  { key: "qty", label: "Qty Consumed", kind: "float", width: 120 },
  { key: "uom", label: "UOM", kind: "text", width: 70 },
  { key: "amount", label: "Value", kind: "currency", width: 130 },
  { key: "entries", label: "Entries", kind: "int", width: 80 },
  { key: "firstText", label: "First", kind: "text", width: 100 },
  { key: "lastText", label: "Last", kind: "text", width: 100 },
];

export default async function DepartmentWiseConsumptionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("stock");
  const sp = await searchParams;
  const today = siteToday();
  const f = { fromDate: dateParam(sp.from_date, `${today.slice(0, 8)}01`), toDate: dateParam(sp.to_date, today), department: one(sp.department), itemGroup: one(sp.item_group) };
  const fields: ReportFilterField[] = [
    { name: "from_date", label: "From Date", kind: "date", required: true },
    { name: "to_date", label: "To Date", kind: "date", required: true },
    { name: "department", label: "Department", kind: "link", lookup: "consumptionDepartment" },
    { name: "item_group", label: "Item Group", kind: "link", lookup: "itemGroup" },
  ];
  const rows = await loadConsumptionByDepartment(f);
  const hrefs = await itemHrefs(db, rows.map((r) => r.item_code));
  // A subtotal row per department (indent 0), its items under it (indent 1), as a tree report draws them.
  const view: Record<string, unknown>[] = [];
  for (const dep of [...new Set(rows.map((r) => r.department))]) {
    const mine = rows.filter((r) => r.department === dep);
    view.push({ department: dep, indent: 0, amount: mine.reduce((a, r) => a + r.amount, 0), entries: null, item_code: "", item_name: `${mine.length} item${mine.length === 1 ? "" : "s"}` });
    for (const r of mine) view.push({ ...r, department: "", indent: 1, firstText: dmy(r.first_date), lastText: dmy(r.last_date), itemHref: hrefs.get(r.item_code) ?? null });
  }
  return (
    <>
      <PageHeader crumbs={["Stock", "Stock Reports"]} title="Department-wise Consumption" actions={<ReportMenu title="Department-wise Consumption" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportFilters fields={fields} values={{ from_date: f.fromDate, to_date: f.toDate, department: f.department, item_group: f.itemGroup }} />
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
