// The Stock workspace's other reports, one registry (final comparison, 30-11-2026; docs/purchase/16): each
// report's title, its card on the old workspace, its filters and columns as the old report's .js / .py had
// them, and what it reads — as ERPNext 14.92's report queries read — before stock/reports-stock-more.ts
// works it out. Read only. Server only.
//
// Four are Report Builder reports on the old site (Serial No Status, Serial No Warranty Expiry, Serial No
// Service Contract Expiry, Item-wise Price List Rate): a saved list of one DocType with its columns, filters
// and sort; they are drawn so here, a page of rows at a time.

import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import type { ReportColumn } from "@/components/purchase/stock/ReportTable";
import { fyStartOf } from "../financial-year";
import { siteToday } from "../format";
import { DEFAULT_COMPANY } from "../doc/master-form";
import { docRecordPath, masterPath, PURCHASE_PATHS } from "../routes";
import {
  averageValuationRates, batchItemExpiryStatus, batchWiseBalanceHistory, batchWiseBalanceRefusal, itemPrices, itemPriceStrings, itemShortage,
  itemVariantDetails, itemwiseRecommendedReorderLevel, lastPurchaseRates, reorderLevelRefusal, requestedItemsToBeTransferred, scrub,
  serialCountWarehouseRefusal, stockAnalytics, stockQtyVsSerialNoCount, type AnalyticsRange, type FiscalYear,
} from "./reports-stock-more";

type Params = Record<string, string | string[] | undefined>;
type Row = Record<string, unknown>;

export type StockMoreReportKey =
  | "serialNoStatus" | "serialNoWarrantyExpiry" | "serialNoServiceContractExpiry" | "itemwisePriceListRate" | "stockAnalytics"
  | "stockQtyVsSerialNoCount" | "itemShortageReport" | "batchWiseBalanceHistory" | "requestedItemsToBeTransferred"
  | "batchItemExpiryStatus" | "itemPricesReport" | "itemwiseRecommendedReorderLevel" | "itemVariantDetails";

export interface ReportAnswer {
  rows: Row[];
  /** Columns worked out from the filters (Stock Analytics' periods, Item Variant Details' attributes). */
  columns?: ReportColumn[];
  /** The report's own refusal (frappe.throw), shown in place of rows. */
  refusal?: string;
  /** A Report Builder page: how many records match in all. */
  total?: number;
  /** A message the report printed (frappe.msgprint). */
  note?: string;
}

export interface StockMoreReport {
  key: StockMoreReportKey;
  title: string;
  /** The old Stock workspace's card. */
  card: "Key Reports" | "Other Reports" | "Serial No and Batch";
  filters: (today: string) => readonly ReportFilterField[];
  /** The filters' starting values (the report's .js defaults). */
  defaults: (today: string) => Record<string, string>;
  columns: readonly ReportColumn[];
  run: (db: PrismaClient, f: Record<string, string | null>, today: string) => Promise<ReportAnswer>;
}

const one = (v: string | string[] | undefined) => {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s.slice(0, 140) : null;
};
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const fyStart = (today: string) => `${fyStartOf(today)}-04-01`;
const fyEnd = (today: string) => `${fyStartOf(today) + 1}-03-31`;
const PAGE_LENGTHS = ["20", "100", "500", "2500"] as const;

/** The filters as the page's address gives them, each report's defaults under them. */
export function reportFilterValues(r: StockMoreReport, sp: Params, today: string): Record<string, string | null> {
  const d = r.defaults(today);
  const out: Record<string, string | null> = {};
  for (const f of r.filters(today)) out[f.name] = one(sp[f.name]) ?? d[f.name] ?? null;
  return out;
}

/** A warehouse and every one below it (apply_warehouse_filter's lft / rgt). */
async function warehouseSubtree(db: PrismaClient, root: string): Promise<string[]> {
  const rows = await db.purchaseWarehouse.findMany({ select: { code: true, parentCode: true } });
  const kids = new Map<string, string[]>();
  for (const r of rows) if (r.parentCode) kids.set(r.parentCode, [...(kids.get(r.parentCode) ?? []), r.code]);
  const out: string[] = [];
  const walk = (c: string, depth: number) => {
    out.push(c);
    if (depth < 100) for (const k of kids.get(c) ?? []) walk(k, depth + 1);
  };
  walk(root, 0);
  return out;
}

/** An item group and every one below it. */
async function itemGroupSubtree(db: PrismaClient, root: string): Promise<string[]> {
  const rows = await db.purchaseItemGroup.findMany({ select: { code: true, parentCode: true } });
  const kids = new Map<string, string[]>();
  for (const r of rows) if (r.parentCode) kids.set(r.parentCode, [...(kids.get(r.parentCode) ?? []), r.code]);
  const out: string[] = [];
  const walk = (c: string, depth: number) => {
    out.push(c);
    if (depth < 100) for (const k of kids.get(c) ?? []) walk(k, depth + 1);
  };
  walk(root, 0);
  return out;
}

/** The items' pages by code. */
async function itemHrefMap(db: PrismaClient, codes: Iterable<string>): Promise<Map<string, string>> {
  const list = [...new Set(codes)];
  const out = new Map<string, string>();
  for (let i = 0; i < list.length; i += 5000) {
    for (const r of await db.purchaseItem.findMany({ where: { code: { in: list.slice(i, i + 5000) } }, select: { id: true, code: true } })) out.set(r.code, masterPath("items", r.id));
  }
  return out;
}

/** The record pages of one table's records by their name (code / number), for a column's links. */
async function hrefsBy(db: PrismaClient, table: string, key: string, base: string, names: Iterable<string | null | undefined>): Promise<Map<string, string>> {
  const list = [...new Set([...names].filter((x): x is string => !!x))];
  if (!list.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; k: string }[]>`SELECT id, ${Prisma.raw(`"${key}"`)} AS k FROM ${Prisma.raw(`"${table}"`)} WHERE ${Prisma.raw(`"${key}"`)} IN (${Prisma.join(list)})`;
  return new Map(rows.map((r) => [r.k, docRecordPath(base, r.id)]));
}

const withItemHrefs = async (db: PrismaClient, rows: Row[], key = "item"): Promise<Row[]> => {
  const hrefs = await itemHrefMap(db, rows.map((r) => String(r[key] ?? "")));
  return rows.map((r): Row => ({ ...r, itemHref: hrefs.get(String(r[key] ?? "")) ?? null }));
};

// --- Report Builder reports -----------------------------------------------------------------------

interface BuilderSpec {
  table: string;
  /** [fieldname, label, kind] in the saved report's order. */
  fields: readonly [string, string, ReportColumn["kind"]][];
  where: Prisma.Sql;
  order: Prisma.Sql;
}

/** A saved Report Builder view: its columns over the records' old rows, its filters, its sort, a page at a time. */
async function builder(db: PrismaClient, spec: BuilderSpec, f: Record<string, string | null>, extra: Prisma.Sql[]): Promise<ReportAnswer> {
  const limit = Number(f.page_length) || 20;
  const where = [spec.where, ...extra];
  const select = Prisma.join(spec.fields.map(([k]) => Prisma.sql`t.legacy->>${k} AS ${Prisma.raw(`"${k}"`)}`), ", ");
  const [rows, count] = await Promise.all([
    db.$queryRaw<Row[]>`SELECT t.id, ${select} FROM ${Prisma.raw(`"${spec.table}"`)} t WHERE ${Prisma.join(where, " AND ")} ORDER BY ${spec.order} LIMIT ${limit}`,
    db.$queryRaw<{ c: number }[]>`SELECT COUNT(*)::int AS c FROM ${Prisma.raw(`"${spec.table}"`)} t WHERE ${Prisma.join(where, " AND ")}`,
  ]);
  const typed = rows.map((r) => {
    const o: Row = { id: r.id };
    for (const [k, , kind] of spec.fields) o[k] = kind === "float" || kind === "currency" ? (r[k] === null ? null : Number(r[k])) : r[k];
    return o;
  });
  return { rows: typed, total: count[0]?.c ?? 0 };
}

const builderColumns = (fields: BuilderSpec["fields"], links: Record<string, ReportColumn["link"]> = {}): ReportColumn[] =>
  fields.map(([key, label, kind]) => ({ key, label, kind, width: 120, link: links[key] }));

const SERIAL_STATUS: BuilderSpec["fields"] = [
  ["name", "Serial No", "text"], ["item_code", "Item Code", "text"], ["warehouse", "Warehouse", "text"], ["item_name", "Item Name", "text"],
  ["description", "Description", "text"], ["item_group", "Item Group", "text"], ["brand", "Brand", "text"],
  ["purchase_document_type", "Creation Document Type", "text"], ["purchase_document_no", "Creation Document No", "text"],
  ["purchase_date", "Creation Date", "date"], ["customer", "Customer", "text"], ["customer_name", "Customer Name", "text"],
  ["purchase_rate", "Incoming Rate", "currency"], ["delivery_document_type", "Delivery Document Type", "text"],
  ["delivery_document_no", "Delivery Document No", "text"], ["delivery_date", "Delivery Date", "date"], ["supplier", "Supplier", "text"],
  ["supplier_name", "Supplier Name", "text"],
];
const SERIAL_WARRANTY: BuilderSpec["fields"] = [
  ["name", "Serial No", "text"], ["item_code", "Item Code", "text"], ["warranty_expiry_date", "Warranty Expiry Date", "date"],
  ["warranty_period", "Warranty Period (Days)", "int"], ["maintenance_status", "Maintenance Status", "text"],
  ["purchase_document_no", "Creation Document No", "text"], ["purchase_date", "Creation Date", "date"], ["supplier", "Supplier", "text"],
  ["supplier_name", "Supplier Name", "text"], ["delivery_document_no", "Delivery Document No", "text"], ["delivery_date", "Delivery Date", "date"],
  ["customer", "Customer", "text"], ["customer_name", "Customer Name", "text"], ["item_name", "Item Name", "text"],
  ["description", "Description", "text"], ["item_group", "Item Group", "text"], ["brand", "Brand", "text"],
];
const SERIAL_AMC: BuilderSpec["fields"] = [
  ["name", "Serial No", "text"], ["item_code", "Item Code", "text"], ["amc_expiry_date", "AMC Expiry Date", "date"],
  ["maintenance_status", "Maintenance Status", "text"], ["delivery_document_no", "Delivery Document No", "text"], ["customer", "Customer", "text"],
  ["customer_name", "Customer Name", "text"], ["item_name", "Item Name", "text"], ["description", "Description", "text"],
  ["item_group", "Item Group", "text"], ["brand", "Brand", "text"],
];
const PRICE_LIST_RATE: BuilderSpec["fields"] = [
  ["name", "ID", "text"], ["price_list", "Price List", "text"], ["currency", "Currency", "text"], ["item_code", "Item Code", "text"],
  ["brand", "Brand", "text"], ["price_list_rate", "Rate", "currency"],
];

const serialFilters = (): readonly ReportFilterField[] => [
  { name: "name", label: "Serial No", kind: "data" },
  { name: "item_code", label: "Item Code", kind: "link", lookup: "stdItem" },
  { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" },
  { name: "page_length", label: "Rows", kind: "select", options: PAGE_LENGTHS },
];
const serialWhere = (f: Record<string, string | null>): Prisma.Sql[] => [
  ...(f.name ? [Prisma.sql`t.code ILIKE ${`%${f.name}%`}`] : []),
  ...(f.item_code ? [Prisma.sql`t.item_code = ${f.item_code}`] : []),
  ...(f.warehouse ? [Prisma.sql`COALESCE(t.warehouse_code, '') = ${f.warehouse}`] : []),
];
const linkRows = async (db: PrismaClient, rows: Row[]) => {
  const items = await itemHrefMap(db, rows.map((r) => String(r.item_code ?? "")));
  return rows.map((r) => ({ ...r, itemHref: items.get(String(r.item_code ?? "")) ?? null, nameHref: docRecordPath(PURCHASE_PATHS.serialNos, String(r.id)) }));
};
/** The two expiry reports' saved filters: delivered (Delivery Note or Sales Invoice) and no warehouse. */
const delivered = Prisma.sql`COALESCE(t.legacy->>'delivery_document_type', '') IN ('Delivery Note', 'Sales Invoice') AND COALESCE(t.warehouse_code, '') = ''`;

// --- The registry ---------------------------------------------------------------------------------

const COMPANY: ReportFilterField = { name: "company", label: "Company", kind: "link", lookup: "company", required: true };
/** Warehouse Type: the old site had one, Transit (Goods In Transit's two warehouses). */
const WAREHOUSE_TYPE: ReportFilterField = { name: "warehouse_type", label: "Warehouse Type", kind: "select", options: ["", "Transit"] };

/** The non-group warehouses of a type (the reports' warehouse_type filter). */
async function warehousesOfType(db: PrismaClient, type: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ code: string }[]>`SELECT code FROM purchase_warehouses WHERE legacy->>'warehouse_type' = ${type} AND NOT is_group`;
  return rows.map((r) => r.code);
}

export const STOCK_MORE_REPORTS: readonly StockMoreReport[] = [
  {
    key: "serialNoStatus", title: "Serial No Status", card: "Serial No and Batch",
    filters: serialFilters, defaults: () => ({ page_length: "20" }),
    columns: builderColumns(SERIAL_STATUS, { name: "self", item_code: "item" }),
    run: async (db, f) => {
      const a = await builder(db, { table: "purchase_serial_nos", fields: SERIAL_STATUS, where: Prisma.sql`TRUE`, order: Prisma.sql`t.code DESC` }, f, serialWhere(f));
      return { ...a, rows: await linkRows(db, a.rows) };
    },
  },
  {
    key: "serialNoWarrantyExpiry", title: "Serial No Warranty Expiry", card: "Serial No and Batch",
    filters: serialFilters, defaults: () => ({ page_length: "20" }),
    columns: builderColumns(SERIAL_WARRANTY, { name: "self", item_code: "item" }),
    run: async (db, f) => {
      const a = await builder(db, { table: "purchase_serial_nos", fields: SERIAL_WARRANTY, where: delivered, order: Prisma.sql`t.legacy->>'modified' DESC` }, f, serialWhere(f));
      return { ...a, rows: await linkRows(db, a.rows) };
    },
  },
  {
    key: "serialNoServiceContractExpiry", title: "Serial No Service Contract Expiry", card: "Serial No and Batch",
    filters: serialFilters, defaults: () => ({ page_length: "20" }),
    columns: builderColumns(SERIAL_AMC, { name: "self", item_code: "item" }),
    run: async (db, f) => {
      const a = await builder(db, { table: "purchase_serial_nos", fields: SERIAL_AMC, where: delivered, order: Prisma.sql`t.legacy->>'modified' DESC` }, f, serialWhere(f));
      return { ...a, rows: await linkRows(db, a.rows) };
    },
  },
  {
    key: "itemwisePriceListRate", title: "Item-wise Price List Rate", card: "Key Reports",
    filters: () => [
      { name: "item_code", label: "Item Code", kind: "link", lookup: "stdItem" },
      { name: "price_list", label: "Price List", kind: "link", lookup: "anyPriceList" },
      { name: "page_length", label: "Rows", kind: "select", options: PAGE_LENGTHS },
    ],
    defaults: () => ({ page_length: "20" }),
    columns: builderColumns(PRICE_LIST_RATE, { name: "self", item_code: "item" }),
    run: async (db, f) => {
      const a = await builder(
        db,
        { table: "purchase_item_prices", fields: PRICE_LIST_RATE, where: Prisma.sql`TRUE`, order: Prisma.sql`t.legacy->>'modified' ASC` },
        f,
        [...(f.item_code ? [Prisma.sql`t.item_code = ${f.item_code}`] : []), ...(f.price_list ? [Prisma.sql`t.price_list_code = ${f.price_list}`] : [])],
      );
      const items = await itemHrefMap(db, a.rows.map((r) => String(r.item_code ?? "")));
      return { ...a, rows: a.rows.map((r) => ({ ...r, itemHref: items.get(String(r.item_code ?? "")) ?? null, nameHref: docRecordPath(PURCHASE_PATHS.itemPrices, String(r.id)) })) };
    },
  },
  {
    key: "stockAnalytics", title: "Stock Analytics", card: "Key Reports",
    filters: () => [
      // stock_analytics.js as served 30-11-2026 (no Warehouse Type there).
      { name: "item_group", label: "Item Group", kind: "link", lookup: "itemGroup" },
      { name: "item_code", label: "Item", kind: "link", lookup: "stdItem", params: { stock: "1" } },
      { name: "value_quantity", label: "Value Or Qty", kind: "select", options: ["Value", "Quantity"] },
      { name: "brand", label: "Brand", kind: "link", lookup: "brand" },
      COMPANY,
      { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" },
      { name: "from_date", label: "From Date", kind: "date", required: true },
      { name: "to_date", label: "To Date", kind: "date", required: true },
      { name: "range", label: "Range", kind: "select", options: ["Monthly", "Weekly", "Quarterly", "Yearly"] },
    ],
    // stock_analytics.js: the year's start and end (year_start_date / year_end_date), Value, Monthly.
    defaults: (today) => ({ company: DEFAULT_COMPANY, from_date: fyStart(today), to_date: fyEnd(today), value_quantity: "Value", range: "Monthly" }),
    columns: [
      { key: "name", label: "Item", kind: "text", width: 140, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 140 },
      { key: "itemGroup", label: "Item Group", kind: "text", width: 140 },
      { key: "brand", label: "Brand", kind: "text", width: 120 },
      { key: "uom", label: "UOM", kind: "text", width: 120 },
    ],
    run: async (db, f, today) => {
      const range = (f.range ?? "Monthly") as AnalyticsRange;
      let items: string[] | null = null;
      if (f.item_code) items = [f.item_code];
      else {
        const groups = f.item_group ? await itemGroupSubtree(db, f.item_group) : null;
        items = (await db.purchaseItem.findMany({
          where: { isStockItem: true, ...(groups ? { itemGroup: { code: { in: groups } } } : {}), ...(f.brand ? { brand: f.brand } : {}) },
          select: { code: true },
        })).map((i) => i.code);
      }
      const where: Prisma.Sql[] = [Prisma.sql`s.doc_status <> 'Cancelled'`, Prisma.sql`NOT s.is_cancelled`, Prisma.sql`s.posting_date <= ${f.to_date}::date`];
      if (f.company) where.push(Prisma.sql`s.company_code = ${f.company}`);
      if (f.warehouse) where.push(Prisma.sql`s.warehouse_code IN (${Prisma.join(await warehouseSubtree(db, f.warehouse))})`);
      if (items.length) where.push(Prisma.sql`s.item_code IN (${Prisma.join(items)})`);
      else return { rows: [], columns: [] };
      const sle = await db.$queryRaw<{ item_code: string; warehouse_code: string; posting_date: string; actual_qty: number; qty_after_transaction: number; stock_value_difference: number; voucher_type: string; batch_no: string | null }[]>`
        SELECT s.item_code, s.warehouse_code, to_char(s.posting_date, 'YYYY-MM-DD') AS posting_date, s.actual_qty::float8 AS actual_qty,
               s.qty_after_transaction::float8 AS qty_after_transaction, s.stock_value_difference::float8 AS stock_value_difference, s.voucher_type, s.batch_no
        FROM purchase_stock_ledger_entries s WHERE ${Prisma.join(where, " AND ")}
        ORDER BY s.posting_date_time, s.legacy->>'creation', s.actual_qty`;
      const details = await db.purchaseItem.findMany({ where: { code: { in: items } }, select: { code: true, itemName: true, brand: true, stockUom: true, itemGroup: { select: { code: true } } }, orderBy: { code: "asc" } });
      const years: FiscalYear[] = [];
      for (let y = 2015; y <= fyStartOf(today) + 1; y++) years.push({ name: `${y}-${y + 1}`, start: `${y}-04-01`, end: `${y + 1}-03-31` });
      const out = stockAnalytics(
        sle.map((e) => ({ itemCode: e.item_code, warehouse: e.warehouse_code, postingDate: e.posting_date, actualQty: n(e.actual_qty), qtyAfterTransaction: n(e.qty_after_transaction), stockValueDifference: n(e.stock_value_difference), voucherType: e.voucher_type, batchNo: e.batch_no })),
        details.map((d) => ({ name: d.code, itemName: d.itemName, itemGroup: d.itemGroup?.code ?? null, brand: d.brand, stockUom: d.stockUom })),
        { fromDate: f.from_date!, toDate: f.to_date!, range, valueQuantity: f.value_quantity === "Quantity" ? "Quantity" : "Value" },
        years,
        today,
      );
      return { rows: await withItemHrefs(db, out.rows, "name"), columns: out.columns.map((c) => ({ key: c.key, label: c.label, kind: "float", width: 120 })) };
    },
  },
  {
    key: "stockQtyVsSerialNoCount", title: "Stock Qty vs Serial No Count", card: "Key Reports",
    filters: () => [COMPANY, { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse", required: true }],
    defaults: () => ({ company: DEFAULT_COMPANY }),
    columns: [
      { key: "itemCode", label: "Item Code", kind: "text", width: 200, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 200 },
      { key: "total", label: "Serial No Count", kind: "float", width: 150 },
      { key: "stockQty", label: "Stock Qty", kind: "float", width: 150 },
      { key: "difference", label: "Difference", kind: "float", width: 150 },
    ],
    run: async (db, f) => {
      if (!f.warehouse) return { rows: [], refusal: "Please set the Warehouse" };
      const wh = await db.purchaseWarehouse.findUnique({ where: { code: f.warehouse }, select: { company: { select: { code: true } } } });
      const why = serialCountWarehouseRefusal(f.warehouse, f.company ?? "", wh?.company?.code);
      if (why) return { rows: [], refusal: why };
      const [items, counts, bins] = await Promise.all([
        db.purchaseItem.findMany({ where: { hasSerialNo: true }, select: { code: true, itemName: true }, orderBy: { code: "asc" } }),
        db.$queryRaw<{ item_code: string; c: number }[]>`SELECT item_code, COUNT(*)::int AS c FROM purchase_serial_nos WHERE status IN ('Active', 'Expired') AND warehouse_code = ${f.warehouse} GROUP BY item_code`,
        db.purchaseBin.findMany({ where: { warehouseCode: f.warehouse }, select: { itemCode: true, actualQty: true } }),
      ]);
      const rows = stockQtyVsSerialNoCount(
        items.map((i) => ({ itemCode: i.code, itemName: i.itemName })),
        new Map(counts.map((c) => [c.item_code, c.c])),
        new Map(bins.map((b) => [b.itemCode, Number(b.actualQty)])),
      );
      return { rows: await withItemHrefs(db, rows, "itemCode") };
    },
  },
  {
    key: "itemShortageReport", title: "Item Shortage Report", card: "Key Reports",
    filters: () => [COMPANY, { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" }],
    defaults: () => ({ company: DEFAULT_COMPANY }),
    columns: [
      { key: "warehouse", label: "Warehouse", kind: "text", width: 150, link: "self" },
      { key: "itemCode", label: "Item", kind: "text", width: 150, link: "item" },
      { key: "actualQty", label: "Actual Quantity", kind: "float", width: 120 },
      { key: "orderedQty", label: "Ordered Quantity", kind: "float", width: 120 },
      { key: "plannedQty", label: "Planned Quantity", kind: "float", width: 120 },
      { key: "reservedQty", label: "Reserved Quantity", kind: "float", width: 120 },
      { key: "reservedQtyForProduction", label: "Reserved Quantity for Production", kind: "float", width: 120 },
      { key: "projectedQty", label: "Projected Quantity", kind: "float", width: 120 },
      { key: "company", label: "Company", kind: "text", width: 120 },
      { key: "itemName", label: "Item Name", kind: "text", width: 100 },
      { key: "description", label: "Description", kind: "text", width: 120 },
    ],
    run: async (db, f) => {
      const bins = await db.$queryRaw<Row[]>`
        SELECT b.warehouse_code, b.item_code, b.actual_qty::float8 AS a, b.ordered_qty::float8 AS o, b.planned_qty::float8 AS p, b.reserved_qty::float8 AS r,
               b.reserved_qty_for_production::float8 AS rp, b.projected_qty::float8 AS pq, c.code AS company, i.item_name, i.description, i.disabled
        FROM purchase_bins b JOIN purchase_warehouses w ON w.code = b.warehouse_code JOIN purchase_items i ON i.code = b.item_code
        LEFT JOIN purchase_companies c ON c.id = w.company_id WHERE b.projected_qty < 0`;
      const rows = itemShortage(
        bins.map((b) => ({
          warehouse: String(b.warehouse_code), itemCode: String(b.item_code), actualQty: n(b.a), orderedQty: n(b.o), plannedQty: n(b.p), reservedQty: n(b.r),
          reservedQtyForProduction: n(b.rp), projectedQty: n(b.pq), company: s(b.company), itemName: s(b.item_name), description: s(b.description), itemDisabled: !!b.disabled,
        })),
        { company: f.company, warehouses: f.warehouse ? [f.warehouse] : [] },
      );
      const whs = await hrefsBy(db, "purchase_warehouses", "code", PURCHASE_PATHS.warehouses, rows.map((r) => r.warehouse));
      return { rows: (await withItemHrefs(db, rows as unknown as Row[], "itemCode")).map((r) => ({ ...r, warehouseHref: whs.get(String(r.warehouse)) ?? null })) };
    },
  },
  {
    key: "batchWiseBalanceHistory", title: "Batch-Wise Balance History", card: "Key Reports",
    filters: () => [
      COMPANY,
      { name: "from_date", label: "From Date", kind: "date", required: true },
      { name: "to_date", label: "To Date", kind: "date", required: true },
      { name: "item_code", label: "Item Code", kind: "link", lookup: "stdItem", params: { batch: "1" } },
      WAREHOUSE_TYPE,
      { name: "warehouse", label: "Warehouse", kind: "link", lookup: "warehouse" },
      { name: "batch_no", label: "Batch No", kind: "link", lookup: "batch" },
    ],
    defaults: (today) => ({ company: DEFAULT_COMPANY, from_date: fyStart(today), to_date: today }),
    columns: [
      { key: "item", label: "Item", kind: "text", width: 100, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 150 },
      { key: "description", label: "Description", kind: "text", width: 150 },
      { key: "warehouse", label: "Warehouse", kind: "text", width: 100 },
      { key: "batch", label: "Batch", kind: "text", width: 100, link: "self" },
      { key: "openingQty", label: "Opening Qty", kind: "float", width: 90 },
      { key: "inQty", label: "In Qty", kind: "float", width: 80 },
      { key: "outQty", label: "Out Qty", kind: "float", width: 80 },
      { key: "balQty", label: "Balance Qty", kind: "float", width: 90 },
      { key: "uom", label: "UOM", kind: "text", width: 90 },
    ],
    run: async (db, f) => {
      const count = await db.purchaseStockLedgerEntry.count();
      const why = batchWiseBalanceRefusal({ fromDate: f.from_date!, toDate: f.to_date!, itemCode: f.item_code, warehouse: f.warehouse, warehouseType: f.warehouse_type }, count);
      if (why) return { rows: [], refusal: why };
      const where: Prisma.Sql[] = [
        Prisma.sql`s.doc_status <> 'Cancelled'`, Prisma.sql`NOT s.is_cancelled`, Prisma.sql`COALESCE(s.batch_no, '') <> ''`,
        // posting_datetime <= "<to date> 23:59:59": every entry of the To Date and before, by its own (site) date.
        Prisma.sql`s.posting_date <= ${f.to_date}::date`,
      ];
      if (f.warehouse) where.push(Prisma.sql`s.warehouse_code IN (${Prisma.join(await warehouseSubtree(db, f.warehouse))})`);
      else if (f.warehouse_type) {
        // Only when the type names some warehouse (the old code skipped an empty list).
        const typed = await warehousesOfType(db, f.warehouse_type);
        if (typed.length) where.push(Prisma.sql`s.warehouse_code IN (${Prisma.join(typed)})`);
      }
      if (f.item_code) where.push(Prisma.sql`s.item_code = ${f.item_code}`);
      if (f.batch_no) where.push(Prisma.sql`s.batch_no = ${f.batch_no}`);
      if (f.company) where.push(Prisma.sql`s.company_code = ${f.company}`);
      const sle = await db.$queryRaw<{ item_code: string; warehouse_code: string; batch_no: string; posting_date: string; q: number }[]>`
        SELECT s.item_code, s.warehouse_code, s.batch_no, to_char(MIN(s.posting_date), 'YYYY-MM-DD') AS posting_date, SUM(s.actual_qty)::float8 AS q
        FROM purchase_stock_ledger_entries s WHERE ${Prisma.join(where, " AND ")}
        GROUP BY s.voucher_no, s.batch_no, s.item_code, s.warehouse_code`;
      const items = await db.purchaseItem.findMany({ where: { code: { in: [...new Set(sle.map((e) => e.item_code))] } }, select: { code: true, itemName: true, description: true, stockUom: true } });
      const rows = batchWiseBalanceHistory(
        sle.map((e) => ({ itemCode: e.item_code, warehouse: e.warehouse_code, batchNo: e.batch_no, postingDate: e.posting_date, actualQty: n(e.q) })),
        new Map(items.map((i) => [i.code, { itemName: i.itemName, description: i.description, stockUom: i.stockUom }])),
        { fromDate: f.from_date!, toDate: f.to_date!, item: f.item_code },
      );
      const batches = await hrefsBy(db, "purchase_batches", "code", PURCHASE_PATHS.batches, rows.map((r) => r.batch));
      return { rows: (await withItemHrefs(db, rows as unknown as Row[])).map((r) => ({ ...r, batchHref: batches.get(String(r.batch)) ?? null })) };
    },
  },
  {
    key: "requestedItemsToBeTransferred", title: "Requested Items To Be Transferred", card: "Other Reports",
    filters: () => [], defaults: () => ({}),
    columns: [
      { key: "materialRequest", label: "Material Request", kind: "text", width: 120, link: "self" },
      { key: "date", label: "Date", kind: "date", width: 100 },
      { key: "itemCode", label: "Item Code", kind: "text", width: 120, link: "item" },
      { key: "qty", label: "Qty", kind: "float", width: 100 },
      { key: "transferredQty", label: "Transferred Qty", kind: "float", width: 100 },
      { key: "qtyToTransfer", label: "Qty to Transfer", kind: "float", width: 100 },
      { key: "itemName", label: "Item Name", kind: "text", width: 150 },
      { key: "description", label: "Description", kind: "text", width: 200 },
      { key: "company", label: "Company", kind: "text", width: 120 },
    ],
    run: async (db) => {
      const raw = await db.$queryRaw<Row[]>`
        SELECT m.id, m.number, to_char(m.transaction_date, 'YYYY-MM-DD') AS date, m.material_request_type AS type, m.doc_status::text AS ds, m.status,
               i.item_code, i.qty::float8 AS qty, i.ordered_qty::float8 AS ordered, i.item_name, i.description, m.company_code
        FROM purchase_material_requests m JOIN purchase_material_request_items i ON i.request_id = m.id
        WHERE m.material_request_type IN ('Material Transfer', 'Material Issue') AND m.doc_status = 'Submitted' ORDER BY m.transaction_date, i.idx`;
      const ids = new Map(raw.map((r) => [String(r.number), String(r.id)]));
      const rows = requestedItemsToBeTransferred(raw.map((r) => ({
        materialRequest: String(r.number), date: String(r.date), type: String(r.type), docStatus: r.ds === "Submitted" ? 1 : 0, status: String(r.status ?? ""),
        itemCode: String(r.item_code), qty: n(r.qty), orderedQty: n(r.ordered), itemName: s(r.item_name), description: s(r.description), company: s(r.company_code),
      })));
      return { rows: (await withItemHrefs(db, rows as unknown as Row[], "itemCode")).map((r) => ({ ...r, materialRequestHref: docRecordPath(PURCHASE_PATHS.materialRequests, ids.get(String(r.materialRequest)) ?? "") })) };
    },
  },
  {
    key: "batchItemExpiryStatus", title: "Batch Item Expiry Status", card: "Other Reports",
    filters: () => [
      { name: "from_date", label: "From Date", kind: "date", required: true },
      { name: "to_date", label: "To Date", kind: "date", required: true },
      { name: "item", label: "Item", kind: "link", lookup: "stdItem", params: { batch: "1" } },
    ],
    defaults: (today) => ({ from_date: fyStart(today), to_date: today }),
    columns: [
      { key: "item", label: "Item", kind: "text", width: 150, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 150 },
      { key: "batch", label: "Batch", kind: "text", width: 150, link: "self" },
      { key: "stockUom", label: "Stock UOM", kind: "text", width: 100 },
      { key: "quantity", label: "Quantity", kind: "float", width: 100 },
      { key: "expiresOn", label: "Expires On", kind: "date", width: 100 },
      { key: "expiryInDays", label: "Expiry (In Days)", kind: "int", width: 130 },
    ],
    run: async (db, f, today) => {
      const raw = await db.$queryRaw<Row[]>`
        SELECT b.id, b.code, b.item_code, b.item_name, b.stock_uom, b.batch_qty::float8 AS q, b.legacy->>'expiry_date' AS expiry,
               COALESCE(b.legacy->>'creation', to_char(b.created_at, 'YYYY-MM-DD HH24:MI:SS')) AS created_at, COALESCE(b.legacy->>'disabled', '0') AS disabled
        FROM purchase_batches b`;
      const rows = batchItemExpiryStatus(
        raw.map((b) => ({
          name: String(b.code), created: String(b.created_at).slice(0, 10), createdAt: String(b.created_at), expiryDate: (b.expiry as string) || null, item: String(b.item_code),
          itemName: s(b.item_name), stockUom: s(b.stock_uom), batchQty: n(b.q), disabled: String(b.disabled) === "1",
        })),
        { fromDate: f.from_date!, toDate: f.to_date!, item: f.item },
        today,
      );
      const ids = new Map(raw.map((b) => [String(b.code), String(b.id)]));
      return { rows: (await withItemHrefs(db, rows as unknown as Row[])).map((r) => ({ ...r, batchHref: docRecordPath(PURCHASE_PATHS.batches, ids.get(String(r.batch)) ?? "") })) };
    },
  },
  {
    key: "itemPricesReport", title: "Item Prices", card: "Other Reports",
    filters: () => [{ name: "items", label: "Items Filter", kind: "select", options: ["Enabled Items only", "Disabled Items only", "All Items"] }],
    defaults: () => ({ items: "Enabled Items only" }),
    columns: [
      { key: "item", label: "Item", kind: "text", width: 100, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 150 },
      { key: "itemGroup", label: "Item Group", kind: "text", width: 125 },
      { key: "brand", label: "Brand", kind: "text", width: 100 },
      { key: "description", label: "Description", kind: "text", width: 150 },
      { key: "uom", label: "UOM", kind: "text", width: 80 },
      { key: "lastPurchaseRate", label: "Last Purchase Rate", kind: "currency", width: 90 },
      { key: "valuationRate", label: "Valuation Rate", kind: "currency", width: 80 },
      { key: "salesPriceList", label: "Sales Price List", kind: "text", width: 180 },
      { key: "purchasePriceList", label: "Purchase Price List", kind: "text", width: 180 },
      { key: "bomRate", label: "BOM Rate", kind: "currency", width: 90 },
    ],
    run: async (db, f) => {
      const [items, prices, po, pr, bins] = await Promise.all([
        db.purchaseItem.findMany({ select: { code: true, itemName: true, brand: true, description: true, stockUom: true, disabled: true, itemGroup: { select: { code: true } } } }),
        db.$queryRaw<Row[]>`
          SELECT ip.item_code, ip.buying, COALESCE(cu.symbol, ip.currency) AS currency, ip.price_list_rate::float8 AS rate, ip.price_list_code
          FROM purchase_item_prices ip JOIN purchase_price_lists pl ON pl.code = ip.price_list_code JOIN purchase_currencies cu ON cu.code = pl.currency
          WHERE pl.enabled ORDER BY ip.legacy->>'creation', ip.erpnext_name`,
        db.$queryRaw<Row[]>`
          SELECT i.item_code, to_char(o.transaction_date, 'YYYY-MM-DD') AS d, i.base_rate::float8 AS r FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.order_id
          WHERE o.doc_status = 'Submitted'`,
        db.$queryRaw<Row[]>`
          SELECT i.item_code, to_char(r.posting_date, 'YYYY-MM-DD') AS d, i.base_rate::float8 AS r FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id = i.receipt_id
          WHERE r.doc_status = 'Submitted'`,
        db.purchaseBin.findMany({ select: { itemCode: true, actualQty: true, valuationRate: true } }),
      ]);
      let seq = 0;
      const rows = itemPrices(
        items.map((i) => ({ code: i.code, itemName: i.itemName, itemGroup: i.itemGroup?.code ?? null, brand: i.brand, description: i.description, stockUom: i.stockUom, disabled: i.disabled })),
        { items: (f.items as "Enabled Items only" | "Disabled Items only" | "All Items") ?? "Enabled Items only" },
        {
          lastPurchase: lastPurchaseRates([...po, ...pr].map((r) => ({ itemCode: String(r.item_code), postingDate: String(r.d), baseRate: n(r.r), seq: seq++ }))),
          valuation: averageValuationRates(bins.map((b) => ({ itemCode: b.itemCode, actualQty: Number(b.actualQty), valuationRate: Number(b.valuationRate) }))),
          prices: itemPriceStrings(prices.map((p) => ({ itemCode: String(p.item_code), buying: !!p.buying, currency: String(p.currency ?? ""), rate: n(p.rate), priceList: String(p.price_list_code) }))),
        },
      );
      return { rows: await withItemHrefs(db, rows as unknown as Row[]) };
    },
  },
  {
    key: "itemwiseRecommendedReorderLevel", title: "Itemwise Recommended Reorder Level", card: "Other Reports",
    filters: () => [
      // itemwise_recommended_reorder_level.js as served: Item Group required, the dates not (the report refuses without them).
      { name: "from_date", label: "From Date", kind: "date" },
      { name: "to_date", label: "To Date", kind: "date" },
      { name: "item_group", label: "Item Group", kind: "link", lookup: "itemGroup", required: true },
      { name: "brand", label: "Brand", kind: "link", lookup: "brand" },
    ],
    defaults: (today) => ({ from_date: fyStart(today), to_date: today }),
    columns: [
      { key: "item", label: "Item", kind: "text", width: 120, link: "item" },
      { key: "itemName", label: "Item Name", kind: "text", width: 120 },
      { key: "itemGroup", label: "Item Group", kind: "text", width: 100 },
      { key: "brand", label: "Brand", kind: "text", width: 100 },
      { key: "description", label: "Description", kind: "text", width: 160 },
      { key: "safetyStock", label: "Safety Stock", kind: "float", width: 160 },
      { key: "leadTimeDays", label: "Lead Time Days", kind: "float", width: 120 },
      { key: "consumed", label: "Consumed", kind: "float", width: 120 },
      { key: "delivered", label: "Delivered", kind: "float", width: 120 },
      { key: "totalOutgoing", label: "Total Outgoing", kind: "float", width: 120 },
      { key: "avgDailyOutgoing", label: "Avg Daily Outgoing", kind: "float", width: 160 },
      { key: "reorderLevel", label: "Reorder Level", kind: "float", width: 120 },
    ],
    run: async (db, f) => {
      if (!f.from_date || !f.to_date) return { rows: [], refusal: "From and To dates are required" };
      const why = reorderLevelRefusal(f.from_date, f.to_date);
      if (why) return { rows: [], refusal: why };
      const groups = f.item_group ? await itemGroupSubtree(db, f.item_group) : null;
      const [items, consumed, delivered] = await Promise.all([
        db.purchaseItem.findMany({
          where: { isStockItem: true, disabled: false, ...(f.brand ? { brand: f.brand } : {}), ...(groups ? { itemGroup: { code: { in: groups } } } : {}) },
          select: { code: true, itemName: true, description: true, brand: true, safetyStock: true, leadTimeDays: true, itemGroup: { select: { code: true } } },
        }),
        db.$queryRaw<{ item_code: string; q: number }[]>`
          SELECT s.item_code, ABS(SUM(s.actual_qty))::float8 AS q FROM purchase_stock_ledger_entries s
          LEFT JOIN purchase_stock_entries se ON se.number = s.voucher_no
          WHERE s.actual_qty < 0 AND NOT s.is_cancelled AND s.voucher_type NOT IN ('Delivery Note', 'Sales Invoice')
            AND (se.purpose IS NULL OR se.purpose NOT IN ('Material Transfer for Manufacture', 'Material Transfer', 'Send to Subcontractor'))
            AND s.posting_date BETWEEN ${f.from_date}::date AND ${f.to_date}::date
          GROUP BY s.item_code`,
        db.$queryRaw<{ item_code: string; q: number }[]>`
          SELECT i.item_code, SUM(i.stock_qty)::float8 AS q FROM purchase_delivery_note_items i JOIN purchase_delivery_notes d ON d.id = i.delivery_note_id
          WHERE d.doc_status = 'Submitted' AND d.posting_date BETWEEN ${f.from_date}::date AND ${f.to_date}::date GROUP BY i.item_code`,
      ]);
      const rows = itemwiseRecommendedReorderLevel(
        items.map((i) => ({ code: i.code, itemName: i.itemName, itemGroup: i.itemGroup?.code ?? null, brand: i.brand, description: i.description, safetyStock: Number(i.safetyStock), leadTimeDays: i.leadTimeDays })),
        new Map(consumed.map((c) => [c.item_code, n(c.q)])),
        new Map(delivered.map((c) => [c.item_code, n(c.q)])),
        { fromDate: f.from_date!, toDate: f.to_date! },
      );
      return { rows: await withItemHrefs(db, rows as unknown as Row[]) };
    },
  },
  {
    key: "itemVariantDetails", title: "Item Variant Details", card: "Other Reports",
    // item_variant_details.js: a template (has_variants).
    filters: () => [{ name: "item", label: "Item", kind: "link", lookup: "stdItem", required: true, params: { templates: "1" } }],
    defaults: () => ({}),
    columns: [{ key: "variantName", label: "Variant", kind: "text", width: 200, link: "item" }],
    run: async (db, f) => {
      if (!f.item) return { rows: [] };
      const template = await db.purchaseItem.findUnique({ where: { code: f.item }, select: { id: true, attributes: { select: { attribute: true }, orderBy: { idx: "asc" } } } });
      if (!template) return { rows: [], refusal: `Item ${f.item} not found` };
      const tail: ReportColumn[] = [
        { key: "avgBuyingPriceListRate", label: "Avg. Buying Price List Rate", kind: "currency", width: 150 },
        { key: "avgSellingPriceListRate", label: "Avg. Selling Price List Rate", kind: "currency", width: 150 },
        { key: "currentStock", label: "Current Stock", kind: "float", width: 120 },
        { key: "inProduction", label: "In Production", kind: "float", width: 150 },
        { key: "openOrders", label: "Open Sales Orders", kind: "float", width: 150 },
      ];
      const columns: ReportColumn[] = [...template.attributes.map((a) => ({ key: `attr_${scrub(a.attribute)}`, label: a.attribute, kind: "text" as const, width: 100 })), ...tail];
      const variants = await db.purchaseItem.findMany({ where: { variantOfId: template.id, disabled: false }, select: { code: true, attributes: { select: { attribute: true, attributeValue: true } } } });
      if (!variants.length) return { rows: [], columns, note: "There aren't any item variants for the selected item" };
      const codes = variants.map((v) => v.code);
      const [stock, buying, selling] = await Promise.all([
        db.$queryRaw<{ item_code: string; a: number; p: number }[]>`SELECT item_code, SUM(actual_qty)::float8 AS a, SUM(planned_qty)::float8 AS p FROM purchase_bins WHERE item_code IN (${Prisma.join(codes)}) GROUP BY item_code`,
        db.$queryRaw<{ item_code: string; r: number }[]>`SELECT item_code, AVG(price_list_rate)::float8 AS r FROM purchase_item_prices WHERE buying AND item_code IN (${Prisma.join(codes)}) GROUP BY item_code`,
        db.$queryRaw<{ item_code: string; r: number }[]>`SELECT item_code, AVG(price_list_rate)::float8 AS r FROM purchase_item_prices WHERE selling AND item_code IN (${Prisma.join(codes)}) GROUP BY item_code`,
      ]);
      const attrs = new Map(variants.map((v) => [v.code, new Map(v.attributes.map((a) => [a.attribute, a.attributeValue ?? ""]))]));
      const attributeList = [...new Set(variants.flatMap((v) => v.attributes.map((a) => a.attribute)))];
      const rows = itemVariantDetails(
        codes, attrs, attributeList,
        new Map(stock.map((x) => [x.item_code, { actual: n(x.a), planned: n(x.p) }])),
        new Map(buying.map((x) => [x.item_code, n(x.r)])),
        new Map(selling.map((x) => [x.item_code, n(x.r)])),
      );
      return { rows: await withItemHrefs(db, rows, "variantName"), columns };
    },
  },
];

export const stockMoreReport = (key: string): StockMoreReport | undefined => STOCK_MORE_REPORTS.find((r) => r.key === key);

/** The report at this path segment (/purchase/reports/<segment>). */
export function stockMoreReportBySegment(segment: string): StockMoreReport | undefined {
  return STOCK_MORE_REPORTS.find((r) => PURCHASE_PATHS[r.key] === `/purchase/reports/${segment}`);
}

export const stockMoreToday = () => siteToday();

/** The answer, or the refusal for required filters left empty (frappe's "Please set …"). */
export async function runStockMoreReport(db: PrismaClient, r: StockMoreReport, values: Record<string, string | null>, today: string): Promise<ReportAnswer> {
  const missing = r.filters(today).filter((f) => "required" in f && f.required && !values[f.name]);
  if (missing.length) return { rows: [], refusal: `Please set ${missing.map((f) => f.label).join(", ")}` };
  return r.run(db, values, today);
}
