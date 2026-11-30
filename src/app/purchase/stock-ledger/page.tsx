import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { siteToday } from "@/lib/purchase/format";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { defaultStockCompany, fillBalanceSerialNos, loadItemDetails, loadLedger, loadOpeningVouchers, loadPreviousEntry, voucherKey, voucherPages } from "@/lib/purchase/stock/ledger-data";
import { masterPath } from "@/lib/purchase/routes";
import { parseStockFilters } from "@/lib/purchase/stock/report-filters";
import { stockLedger } from "@/lib/purchase/stock/reports";

// Stock › Stock Reports › Stock Ledger (Phase II, owner 21-11-2026): every stock movement between
// the dates, as the old report listed them — equal entry for entry to the old site's own answer of
// 21-11-2026 (npm run golden:stock). With one item and one warehouse it opens with the "'Opening'"
// row (the balance before the From Date), as the old one did.

export const metadata: Metadata = { title: "Stock Ledger" };
export const dynamic = "force-dynamic";

const FIELDS: readonly ReportFilterField[] = [
  { name: "company", label: "Company", kind: "link", lookup: "company", required: true },
  { name: "from_date", label: "From Date", kind: "date", required: true },
  { name: "to_date", label: "To Date", kind: "date", required: true },
  { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" },
  { name: "item_code", label: "Item", kind: "link", lookup: "item" },
  { name: "item_group", label: "Item Group", kind: "link", lookup: "itemGroup" },
  { name: "batch_no", label: "Batch No", kind: "data" },
  { name: "brand", label: "Brand", kind: "data" },
  { name: "voucher_no", label: "Voucher #", kind: "data" },
  { name: "project", label: "Project", kind: "data" },
  { name: "include_uom", label: "Include UOM", kind: "link", lookup: "uom" },
  { name: "valuation_field_type", label: "Valuation Field Type", kind: "select", options: ["Currency", "Float"] },
];

const COLUMNS: readonly ReportColumn[] = [
  { key: "date", label: "Date", kind: "datetime", width: 150 },
  { key: "itemCode", label: "Item", kind: "text", width: 100, link: "item" },
  { key: "itemName", label: "Item Name", kind: "text", width: 100 },
  { key: "stockUom", label: "Stock UOM", kind: "text", width: 90 },
  { key: "inQty", label: "In Qty", kind: "float", width: 80, tone: "in" },
  { key: "outQty", label: "Out Qty", kind: "float", width: 80, tone: "out" },
  { key: "qtyAfterTransaction", label: "Balance Qty", kind: "float", width: 100 },
  { key: "warehouse", label: "Warehouse", kind: "text", width: 150 },
  { key: "itemGroup", label: "Item Group", kind: "text", width: 100 },
  { key: "brand", label: "Brand", kind: "text", width: 100 },
  { key: "description", label: "Description", kind: "text", width: 200 },
  { key: "incomingRate", label: "Incoming Rate", kind: "currency", width: 110 },
  { key: "valuationRate", label: "Avg Rate (Balance Stock)", kind: "currency", width: 180 },
  { key: "inOutRate", label: "Valuation Rate", kind: "currency", width: 140 },
  { key: "stockValue", label: "Balance Value", kind: "currency", width: 110 },
  { key: "stockValueDifference", label: "Value Change", kind: "currency", width: 110 },
  { key: "voucherType", label: "Voucher Type", kind: "text", width: 110 },
  { key: "voucherNo", label: "Voucher #", kind: "text", width: 100, link: "voucher" },
  { key: "batchNo", label: "Batch", kind: "text", width: 100 },
  { key: "serialNo", label: "Serial No", kind: "text", width: 100 },
  { key: "balanceSerialNo", label: "Balance Serial No", kind: "text", width: 100 },
  { key: "project", label: "Project", kind: "text", width: 100 },
  { key: "company", label: "Company", kind: "text", width: 110 },
];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 140) || null;

/** The description as text (ERPNext stored the Item's HTML). */
const plain = (html: string | null) => (html ? html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim() : null);

export default async function StockLedgerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("stock");
  const sp = await searchParams;
  const f = parseStockFilters(sp, siteToday(), await defaultStockCompany(db));
  const [brand, project, includeUom] = [one(sp.brand), one(sp.project), one(sp.include_uom)];
  const valuationFloat = one(sp.valuation_field_type) === "Float";
  let entries = await loadLedger(db, {
    company: f.company, fromDate: f.fromDate, toDate: f.toDate, itemCode: f.itemCode, itemGroup: f.itemGroup,
    warehouse: f.warehouse, batchNo: f.batchNo, voucherNo: f.voucherNo,
  });
  // The report's Project filter (on the entry) and Brand filter (on its item: get_items).
  if (project) entries = entries.filter((e) => e.project === project);
  const items = await loadItemDetails(db, entries.map((e) => e.itemCode));
  if (brand) entries = entries.filter((e) => items.get(e.itemCode)?.brand === brand);
  await fillBalanceSerialNos(db, entries);
  for (const d of items.values()) d.description = plain(d.description);
  // The "'Opening'" row: one item in one warehouse (get_opening_balance). An Opening Stock
  // reconciliation on the From Date becomes the opening row instead of a movement.
  let opening: { qtyAfterTransaction: number; valuationRate: number; stockValue: number } | null = null;
  if (f.itemCode && f.warehouse) {
    opening = (await loadPreviousEntry(db, f.itemCode, f.warehouse, f.fromDate)) ?? { qtyAfterTransaction: 0, valuationRate: 0, stockValue: 0 };
    const openingStock = (await loadOpeningVouchers(db, f.toDate)).stockReconciliations;
    for (const e of [...entries]) {
      if (e.voucherType === "Stock Reconciliation" && e.postingDate === f.fromDate && openingStock.has(e.voucherNo)) {
        opening = { qtyAfterTransaction: e.qtyAfterTransaction, valuationRate: e.valuationRate, stockValue: e.stockValue };
        entries = entries.filter((x) => x !== e);
      }
    }
  }
  // Each row's item and voucher open their pages here (by record ID), as the old report's links did.
  const pages = await voucherPages(db, entries);
  const rows = stockLedger(entries, items, { batchFilter: !!f.batchNo, opening }).map((r) => {
    if ("opening" in r) return { ...r, itemCode: "'Opening'" };
    const id = items.get(r.itemCode)?.id;
    return { ...r, itemHref: id ? masterPath("items", id) : null, voucherHref: pages.get(voucherKey(r.voucherType, r.voucherNo)) ?? null };
  });
  // Include UOM (add_additional_uom_columns): each quantity again in that UOM, by the item's conversion factor.
  let columns: ReportColumn[] = [...COLUMNS];
  if (includeUom) {
    const factors = new Map(
      (await db.purchaseItemUomConversion.findMany({ where: { uom: includeUom, item: { code: { in: [...items.keys()] } } }, select: { conversionFactor: true, item: { select: { code: true } } } }))
        .map((c) => [c.item.code, Number(c.conversionFactor)]),
    );
    for (const r of rows as unknown as Record<string, unknown>[]) {
      const cf = factors.get(String(r.itemCode)) ?? (items.get(String(r.itemCode))?.stockUom === includeUom ? 1 : 0);
      for (const k of ["inQty", "outQty", "qtyAfterTransaction"]) r[`${k}AltUom`] = cf ? Number(r[k] ?? 0) / cf : null;
    }
    columns = columns.flatMap((c) => (["inQty", "outQty", "qtyAfterTransaction"].includes(c.key) ? [c, { key: `${c.key}AltUom`, label: `${c.label} (${includeUom})`, kind: "float" as const, width: 100 }] : [c]));
  }
  // Valuation Field Type: the rates and values as plain numbers instead of currency.
  if (valuationFloat) columns = columns.map((c) => (c.kind === "currency" ? { ...c, kind: "float" as const } : c));
  return (
    <>
      <PageHeader
        crumbs={["Stock", "Stock Reports"]}
        title="Stock Ledger"
        actions={<ReportMenu title="Stock Ledger" columns={columns} rows={rows as unknown as Record<string, unknown>[]} />}
      />
      <section className="po-card">
        <ReportFilters
          fields={FIELDS}
          values={{
            company: f.company, from_date: f.fromDate, to_date: f.toDate, warehouse: f.warehouse, item_code: f.itemCode,
            item_group: f.itemGroup, batch_no: f.batchNo, voucher_no: f.voucherNo, brand, project, include_uom: includeUom,
            valuation_field_type: valuationFloat ? "Float" : null,
          }}
        />
        <ReportTable columns={columns} rows={rows as unknown as Record<string, unknown>[]} />
      </section>
    </>
  );
}
