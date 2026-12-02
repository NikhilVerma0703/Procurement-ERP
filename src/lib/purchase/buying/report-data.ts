// The rows the Buying reports read (the final Buying audit, 30-11-2026; docs/purchase/16 §8): each the old report's
// own query over this module's tables, with figures as float8 and dates as "YYYY-MM-DD", for buying/reports.ts to
// work out. Plain SELECTs. Server only.
//
// What this module does not hold reads as nothing, as an empty table did on the old site: Purchase Invoices (one was
// ever made there, and it is not brought over), Supplier Quotations (none were ever made), Projects.

import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "../server/db";
import {
  treeOrder, type AnalyticsEntry, type AnalyticsTree, type ConsumedEntry, type PartyAddress, type PartyContact, type PoAnalysisInput, type RequestedItemInput,
  type TrackerMrRow, type TrackerPoRow, type TrendsLine, type TreeNode,
} from "./reports";

const SUBMITTED = "Submitted";
const d = (col: string) => Prisma.raw(`to_char(${col}, 'YYYY-MM-DD')`);

/** The company the reports start on (frappe.defaults' default company): the one the most POs name. */
export async function defaultBuyingCompany(): Promise<string | null> {
  const r = await db.$queryRaw<{ code: string }[]>`
    SELECT c.code FROM purchase_companies c LEFT JOIN purchase_orders o ON o.company_id = c.id
    GROUP BY c.code ORDER BY count(o.id) DESC, c.code LIMIT 1`;
  return r[0]?.code ?? null;
}

// ---------------------------------------------------------------------------------------------

export interface PoAnalysisFilters {
  company: string;
  fromDate: string;
  toDate: string;
  purchaseOrder: string | null;
  statuses: string[];
  project: string | null;
}

/** get_data + update_received_amount: one row per PO line, POs submitted and not Stopped or Closed. */
export async function loadPoAnalysis(f: PoAnalysisFilters): Promise<(PoAnalysisInput & { poId: string })[]> {
  const where: Prisma.Sql[] = [
    Prisma.sql`o.doc_status::text = ${SUBMITTED}`,
    Prisma.sql`o.status::text NOT IN ('Stopped', 'Closed')`,
    Prisma.sql`c.code = ${f.company}`,
    Prisma.sql`o.transaction_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date`,
  ];
  if (f.purchaseOrder) where.push(Prisma.sql`o.number = ${f.purchaseOrder}`);
  if (f.statuses.length) where.push(Prisma.sql`o.status::text IN (${Prisma.join(f.statuses)})`);
  if (f.project) where.push(Prisma.sql`i.project = ${f.project}`);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT o.id AS po_id, COALESCE(i.erpnext_name, i.id) AS name, ${d("o.transaction_date")} AS date, ${d("i.schedule_date")} AS required_date, i.project,
      o.number AS purchase_order, o.status::text AS status, s.code AS supplier, i.item_code, i.qty::float8 AS qty, i.received_qty::float8 AS received_qty,
      i.base_amount::float8 AS amount, (i.billed_amt * COALESCE(o.conversion_rate, 1))::float8 AS billed_amount, w.code AS warehouse, c.code AS company,
      COALESCE((SELECT sum(ri.base_amount) FROM purchase_receipt_items ri JOIN purchase_receipts r ON r.id = ri.receipt_id
                 WHERE ri.order_item_id = i.id AND r.doc_status::text = ${SUBMITTED}), 0)::float8 AS received_qty_amount
    FROM purchase_orders o
    JOIN purchase_order_items i ON i.order_id = o.id
    JOIN purchase_suppliers s ON s.id = o.supplier_id
    JOIN purchase_companies c ON c.id = o.company_id
    LEFT JOIN purchase_warehouses w ON w.id = o.set_warehouse_id
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY o.transaction_date, o.number, i.idx`;
  return rows.map((r) => ({
    name: String(r.name), date: String(r.date), requiredDate: (r.required_date as string | null) ?? null, project: (r.project as string | null) ?? null,
    purchaseOrder: String(r.purchase_order), status: String(r.status), supplier: String(r.supplier), itemCode: String(r.item_code), qty: Number(r.qty),
    receivedQty: Number(r.received_qty), billedQty: 0, amount: Number(r.amount), billedAmount: Number(r.billed_amount), receivedQtyAmount: Number(r.received_qty_amount),
    warehouse: (r.warehouse as string | null) ?? null, company: String(r.company), poId: String(r.po_id),
  }));
}

// ---------------------------------------------------------------------------------------------

export interface RequestedItemsFilters {
  company: string;
  fromDate: string;
  toDate: string;
  materialRequest: string | null;
  itemCode: string | null;
}

/** Purchase requests, submitted, not Stopped, not fully received: their rows (grouped by reports.ts). */
export async function loadRequestedItems(f: RequestedItemsFilters): Promise<(RequestedItemInput & { mrId: string })[]> {
  const where: Prisma.Sql[] = [
    Prisma.sql`m.material_request_type = 'Purchase'`,
    Prisma.sql`m.doc_status::text = ${SUBMITTED}`,
    Prisma.sql`m.status <> 'Stopped'`,
    Prisma.sql`m.per_received < 100`,
    Prisma.sql`m.transaction_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date`,
    Prisma.sql`m.company_code = ${f.company}`,
  ];
  if (f.materialRequest) where.push(Prisma.sql`m.number = ${f.materialRequest}`);
  if (f.itemCode) where.push(Prisma.sql`i.item_code = ${f.itemCode}`);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT m.id AS mr_id, m.number AS material_request, ${d("m.transaction_date")} AS date, ${d("i.schedule_date")} AS required_date, i.item_code, i.item_name, i.description,
      COALESCE(i.uom, '') AS uom, COALESCE(i.stock_uom, '') AS stock_uom, i.qty::float8 AS qty, i.stock_qty::float8 AS stock_qty,
      i.ordered_qty::float8 AS ordered_qty, i.received_qty::float8 AS received_qty, m.company_code AS company
    FROM purchase_material_requests m JOIN purchase_material_request_items i ON i.request_id = m.id
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY m.transaction_date, m.schedule_date NULLS FIRST, m.number, i.idx`;
  return rows.map((r) => ({
    materialRequest: String(r.material_request), date: String(r.date), requiredDate: (r.required_date as string | null) ?? null, itemCode: String(r.item_code),
    itemName: (r.item_name as string | null) ?? null, description: (r.description as string | null) ?? null, uom: String(r.uom), stockUom: String(r.stock_uom),
    qty: Number(r.qty), stockQty: Number(r.stock_qty), orderedQty: Number(r.ordered_qty), receivedQty: Number(r.received_qty), company: String(r.company), mrId: String(r.mr_id),
  }));
}

// ---------------------------------------------------------------------------------------------

export interface TrackerFilters {
  company: string | null;
  costCenter: string | null;
  project: string | null;
  fromDate: string | null;
  toDate: string | null;
}

/** get_mapped_mr_details, get_po_entries and get_mapped_pr_records. */
export async function loadProcurementTracker(f: TrackerFilters): Promise<{ mrRows: TrackerMrRow[]; poRows: TrackerPoRow[]; receiptDates: Map<string, string> }> {
  // apply_filters_on_query: company, cost centre OR project, the parent's date range.
  const mrWhere: Prisma.Sql[] = [Prisma.sql`m.doc_status::text = ${SUBMITTED}`, Prisma.sql`m.per_ordered >= 0`];
  const poWhere: Prisma.Sql[] = [Prisma.sql`o.doc_status::text = ${SUBMITTED}`, Prisma.sql`o.status::text NOT IN ('Closed', 'Completed', 'Cancelled')`];
  if (f.company) {
    mrWhere.push(Prisma.sql`m.company_code = ${f.company}`);
    poWhere.push(Prisma.sql`c.code = ${f.company}`);
  }
  if (f.costCenter || f.project) {
    mrWhere.push(Prisma.sql`(i.cost_center = ${f.costCenter} OR i.legacy->>'project' = ${f.project})`);
    poWhere.push(Prisma.sql`(cc.code = ${f.costCenter} OR i.project = ${f.project})`);
  }
  if (f.fromDate) {
    mrWhere.push(Prisma.sql`m.transaction_date >= ${f.fromDate}::date`);
    poWhere.push(Prisma.sql`o.transaction_date >= ${f.fromDate}::date`);
  }
  if (f.toDate) {
    mrWhere.push(Prisma.sql`m.transaction_date <= ${f.toDate}::date`);
    poWhere.push(Prisma.sql`o.transaction_date <= ${f.toDate}::date`);
  }
  const [mr, po, pr] = await Promise.all([
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT i.erpnext_name AS name, m.number AS parent, ${d("m.transaction_date")} AS transaction_date, m.per_ordered::float8 AS per_ordered,
        COALESCE(m.created_by, m.legacy->>'owner') AS owner, i.amount::float8 AS amount, i.qty::float8 AS qty, i.item_code, i.uom, m.status,
        i.legacy->>'project' AS project, i.cost_center
      FROM purchase_material_requests m JOIN purchase_material_request_items i ON i.request_id = m.id
      WHERE ${Prisma.join(mrWhere, " AND ")}
      ORDER BY m.number, i.idx`,
    // GROUP BY parent.name, child.material_request_item: one row per PO and request row (the first PO row of it).
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT DISTINCT ON (o.id, COALESCE(i.material_request_item, ''))
        COALESCE(i.erpnext_name, i.id) AS name, o.number AS parent, cc.code AS cost_center, i.project, w.code AS warehouse, i.material_request,
        i.material_request_item, i.item_code, i.stock_uom, i.qty::float8 AS qty, i.amount::float8 AS amount, i.base_amount::float8 AS base_amount,
        ${d("i.schedule_date")} AS schedule_date, ${d("o.transaction_date")} AS transaction_date, s.code AS supplier, o.status::text AS status,
        COALESCE(o.created_by, o.legacy->>'owner') AS owner, o.transaction_date AS sort_date
      FROM purchase_orders o
      JOIN purchase_order_items i ON i.order_id = o.id
      JOIN purchase_suppliers s ON s.id = o.supplier_id
      JOIN purchase_companies c ON c.id = o.company_id
      LEFT JOIN purchase_cost_centers cc ON cc.id = i.cost_center_id
      LEFT JOIN purchase_warehouses w ON w.id = i.warehouse_id
      WHERE ${Prisma.join(poWhere, " AND ")}
      ORDER BY o.id, COALESCE(i.material_request_item, ''), i.idx`,
    db.$queryRaw<{ po_item: string; posting_date: string }[]>`
      SELECT COALESCE(oi.erpnext_name, oi.id) AS po_item, max(${d("r.posting_date")}) AS posting_date
      FROM purchase_receipt_items ri
      JOIN purchase_receipts r ON r.id = ri.receipt_id
      JOIN purchase_order_items oi ON oi.id = ri.order_item_id
      WHERE r.doc_status::text = ${SUBMITTED} AND r.status NOT IN ('Closed', 'Completed', 'Cancelled')
      GROUP BY 1`,
  ]);
  const poSorted = [...po].sort((a, b) => String(a.sort_date).localeCompare(String(b.sort_date)) || String(a.parent).localeCompare(String(b.parent)));
  return {
    mrRows: mr.map((r) => ({
      name: String(r.name), parent: String(r.parent), transactionDate: String(r.transaction_date), perOrdered: Number(r.per_ordered), owner: (r.owner as string | null) ?? null,
      amount: Number(r.amount), qty: Number(r.qty), itemCode: String(r.item_code), uom: String(r.uom), status: String(r.status), project: (r.project as string | null) ?? null,
      costCenter: (r.cost_center as string | null) ?? null,
    })),
    poRows: poSorted.map((r) => ({
      name: String(r.name), parent: String(r.parent), costCenter: (r.cost_center as string | null) ?? null, project: (r.project as string | null) ?? null,
      warehouse: (r.warehouse as string | null) ?? null, materialRequest: (r.material_request as string | null) ?? null, materialRequestItem: (r.material_request_item as string | null) ?? null,
      itemCode: String(r.item_code), stockUom: String(r.stock_uom), qty: Number(r.qty), amount: Number(r.amount), baseAmount: Number(r.base_amount),
      scheduleDate: (r.schedule_date as string | null) ?? null, transactionDate: String(r.transaction_date), supplier: String(r.supplier), status: String(r.status),
      owner: (r.owner as string | null) ?? null,
    })),
    receiptDates: new Map(pr.map((r) => [r.po_item, r.posting_date])),
  };
}

// ---------------------------------------------------------------------------------------------

/** The submitted lines of a fiscal year for the trends reports (a PO not Closed; a receipt by its posting date). */
export async function loadTrendsLines(trans: "Purchase Order" | "Purchase Receipt", company: string, fy: { start: string; end: string }): Promise<TrendsLine[]> {
  const rows =
    trans === "Purchase Order"
      ? await db.$queryRaw<Record<string, unknown>[]>`
          SELECT ${d("o.transaction_date")} AS date, i.item_code, i.item_name, i.item_group, s.code AS supplier, g.code AS supplier_group, i.project,
            i.stock_qty::float8 AS stock_qty, i.base_net_amount::float8 AS base_net_amount
          FROM purchase_orders o JOIN purchase_order_items i ON i.order_id = o.id
          JOIN purchase_suppliers s ON s.id = o.supplier_id LEFT JOIN purchase_supplier_groups g ON g.id = s.supplier_group_id
          JOIN purchase_companies c ON c.id = o.company_id
          WHERE o.doc_status::text = ${SUBMITTED} AND o.status::text <> 'Closed' AND c.code = ${company}
            AND o.transaction_date BETWEEN ${fy.start}::date AND ${fy.end}::date`
      : await db.$queryRaw<Record<string, unknown>[]>`
          SELECT ${d("r.posting_date")} AS date, i.item_code, i.item_name, i.item_group, r.supplier_code AS supplier, g.code AS supplier_group,
            i.legacy->>'project' AS project, i.stock_qty::float8 AS stock_qty, i.base_net_amount::float8 AS base_net_amount
          FROM purchase_receipts r JOIN purchase_receipt_items i ON i.receipt_id = r.id
          LEFT JOIN purchase_suppliers s ON s.code = r.supplier_code LEFT JOIN purchase_supplier_groups g ON g.id = s.supplier_group_id
          WHERE r.doc_status::text = ${SUBMITTED} AND r.company_code = ${company}
            AND r.posting_date BETWEEN ${fy.start}::date AND ${fy.end}::date`;
  return rows.map((r) => ({
    date: String(r.date), itemCode: String(r.item_code), itemName: (r.item_name as string | null) ?? null, itemGroup: (r.item_group as string | null) ?? null,
    supplier: String(r.supplier), supplierGroup: (r.supplier_group as string | null) ?? null, project: (r.project as string | null) ?? null,
    stockQty: Number(r.stock_qty), baseNetAmount: Number(r.base_net_amount),
  }));
}

// ---------------------------------------------------------------------------------------------

/** Purchase Analytics' entries (Analytics.get_data for the purchase DocTypes), and the group tree it needs. */
export async function loadAnalytics(f: { docType: "Purchase Order" | "Purchase Receipt"; tree: AnalyticsTree; value: "Value" | "Quantity"; company: string; fromDate: string; toDate: string }): Promise<{ entries: AnalyticsEntry[]; groups: TreeNode[] }> {
  const po = f.docType === "Purchase Order";
  const docs = po
    ? Prisma.sql`SELECT o.id, s.code AS supplier, s.supplier_name, s.supplier_group_id, o.base_net_total AS base_net_total, o.total_qty AS total_qty, ${d("o.transaction_date")} AS date
                 FROM purchase_orders o JOIN purchase_suppliers s ON s.id = o.supplier_id JOIN purchase_companies c ON c.id = o.company_id
                 WHERE o.doc_status::text = ${SUBMITTED} AND c.code = ${f.company} AND o.transaction_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date`
    : Prisma.sql`SELECT r.id, r.supplier_code AS supplier, COALESCE(r.supplier_name, s.supplier_name) AS supplier_name, s.supplier_group_id, r.base_net_total, r.total_qty, ${d("r.posting_date")} AS date
                 FROM purchase_receipts r LEFT JOIN purchase_suppliers s ON s.code = r.supplier_code
                 WHERE r.doc_status::text = ${SUBMITTED} AND r.company_code = ${f.company} AND r.posting_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date`;
  const items = po
    ? Prisma.sql`SELECT i.item_code, i.item_name, i.stock_uom, i.item_group, i.base_net_amount, i.stock_qty, i.qty, t.date FROM purchase_order_items i JOIN docs t ON t.id = i.order_id`
    : Prisma.sql`SELECT i.item_code, i.item_name, i.stock_uom, i.item_group, i.base_net_amount, i.stock_qty, i.qty, t.date FROM purchase_receipt_items i JOIN docs t ON t.id = i.receipt_id`;
  const value = f.value === "Value";
  let entries: AnalyticsEntry[] = [];
  let groups: TreeNode[] = [];
  if (f.tree === "Supplier" || f.tree === "Supplier Group") {
    const rows = await db.$queryRaw<Record<string, unknown>[]>`
      WITH docs AS (${docs})
      SELECT t.supplier, t.supplier_name, g.code AS supplier_group, ${Prisma.raw(value ? "t.base_net_total" : "t.total_qty")}::float8 AS v, t.date
      FROM docs t LEFT JOIN purchase_supplier_groups g ON g.id = t.supplier_group_id ORDER BY t.date, t.id`;
    entries = rows.map((r) => ({
      entity: String(f.tree === "Supplier" ? r.supplier : r.supplier_group ?? ""), entityName: (r.supplier_name as string | null) ?? null, value: Number(r.v), date: String(r.date),
    }));
    if (f.tree === "Supplier Group") {
      const g = await db.$queryRaw<{ code: string; parent_code: string | null; lft: string | null }[]>`SELECT code, parent_code, legacy->>'lft' AS lft FROM purchase_supplier_groups`;
      groups = treeOrder(g.map((x) => ({ name: x.code, parent: x.parent_code, lft: x.lft === null ? null : Number(x.lft) })));
    }
  } else {
    const rows = await db.$queryRaw<Record<string, unknown>[]>`
      WITH docs AS (${docs}), lines AS (${items})
      SELECT item_code, item_name, stock_uom, item_group,
        ${Prisma.raw(value ? "base_net_amount" : f.tree === "Item" ? "stock_qty" : "qty")}::float8 AS v, date
      FROM lines ORDER BY date`;
    entries = rows.map((r) => ({
      entity: String(f.tree === "Item" ? r.item_code : r.item_group ?? ""), entityName: (r.item_name as string | null) ?? null, stockUom: (r.stock_uom as string | null) ?? null,
      value: Number(r.v), date: String(r.date),
    }));
    if (f.tree === "Item Group") {
      const g = await db.$queryRaw<{ code: string; parent_code: string | null; lft: string | null }[]>`SELECT code, parent_code, legacy->>'lft' AS lft FROM purchase_item_groups`;
      groups = treeOrder(g.map((x) => ({ name: x.code, parent: x.parent_code, lft: x.lft === null ? null : Number(x.lft) })));
    }
  }
  return { entries, groups };
}

// ---------------------------------------------------------------------------------------------

/** Supplier-Wise Sales Analytics' three reads. */
export async function loadSupplierWise(f: { fromDate: string | null; toDate: string | null }): Promise<{ itemSuppliers: Map<string, string[]>; consumed: ConsumedEntry[]; transfers: Set<string> }> {
  const dates = f.fromDate && f.toDate ? Prisma.sql`AND l.posting_date BETWEEN ${f.fromDate}::date AND ${f.toDate}::date` : Prisma.empty;
  const [sup, out, tr] = await Promise.all([
    db.$queryRaw<{ supplier: string; item_code: string }[]>`
      SELECT r.supplier_code AS supplier, i.item_code
      FROM purchase_receipts r JOIN purchase_receipt_items i ON i.receipt_id = r.id JOIN purchase_items it ON it.code = i.item_code AND it.is_stock_item
      WHERE r.doc_status::text = ${SUBMITTED}
      ORDER BY r.posting_date, r.number, i.idx`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT l.item_code, it.item_name, it.description, it.stock_uom, l.actual_qty::float8 AS actual_qty, l.stock_value_difference::float8 AS svd, l.voucher_no, l.voucher_type
      FROM purchase_stock_ledger_entries l JOIN purchase_items it ON it.code = l.item_code
      WHERE NOT l.is_cancelled AND l.actual_qty < 0 ${dates}
      ORDER BY l.posting_date, l.posting_time, l.erpnext_name`,
    db.$queryRaw<{ number: string }[]>`SELECT number FROM purchase_stock_entries WHERE purpose = 'Material Transfer' AND doc_status::text = ${SUBMITTED}`,
  ]);
  const itemSuppliers = new Map<string, string[]>();
  for (const r of sup) {
    if (!itemSuppliers.has(r.item_code)) itemSuppliers.set(r.item_code, []);
    itemSuppliers.get(r.item_code)!.push(r.supplier);
  }
  return {
    itemSuppliers,
    consumed: out.map((r) => ({
      itemCode: String(r.item_code), itemName: (r.item_name as string | null) ?? null, description: (r.description as string | null) ?? null, stockUom: (r.stock_uom as string | null) ?? null,
      actualQty: Number(r.actual_qty), stockValueDifference: Number(r.svd), voucherNo: String(r.voucher_no), voucherType: String(r.voucher_type),
    })),
    transfers: new Set(tr.map((r) => r.number)),
  };
}

// ---------------------------------------------------------------------------------------------

/** Address And Contacts for Party Type Supplier: the suppliers, their addresses and contacts (last modified first). */
export async function loadSupplierAddressesAndContacts(supplier: string | null): Promise<{ parties: { name: string; supplierGroup: string | null }[]; addresses: PartyAddress[]; contacts: PartyContact[] }> {
  const only = supplier ? Prisma.sql`WHERE s.code = ${supplier}` : Prisma.empty;
  const [parties, addresses, contacts] = await Promise.all([
    db.$queryRaw<{ name: string; supplier_group: string | null }[]>`
      SELECT s.code AS name, g.code AS supplier_group FROM purchase_suppliers s LEFT JOIN purchase_supplier_groups g ON g.id = s.supplier_group_id ${only}
      ORDER BY s.updated_at DESC`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT l.link_name AS party, a.address_line1, a.address_line2, a.city, a.state, a.pincode, a.country, a.is_primary_address
      FROM purchase_address_links l JOIN purchase_addresses a ON a.id = l.address_id
      WHERE l.link_doctype = 'Supplier' ${supplier ? Prisma.sql`AND l.link_name = ${supplier}` : Prisma.empty}
      ORDER BY a.updated_at DESC`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT l.link_name AS party, c.first_name, c.last_name, c.phone, c.mobile_no, c.email_id, c.is_primary_contact
      FROM purchase_contact_links l JOIN purchase_contacts c ON c.id = l.contact_id
      WHERE l.link_doctype = 'Supplier' ${supplier ? Prisma.sql`AND l.link_name = ${supplier}` : Prisma.empty}
      ORDER BY c.updated_at DESC`,
  ]);
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    parties: parties.map((p) => ({ name: p.name, supplierGroup: p.supplier_group })),
    addresses: addresses.map((a) => ({
      party: String(a.party), addressLine1: s(a.address_line1), addressLine2: s(a.address_line2), city: s(a.city), state: s(a.state), pincode: s(a.pincode),
      country: s(a.country), isPrimaryAddress: Boolean(a.is_primary_address),
    })),
    contacts: contacts.map((c) => ({
      party: String(c.party), firstName: s(c.first_name), lastName: s(c.last_name), phone: s(c.phone), mobileNo: s(c.mobile_no), emailId: s(c.email_id),
      isPrimaryContact: Boolean(c.is_primary_contact),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// The three query reports: the old SQL, over this module's tables.

/** Item-wise Purchase History: every submitted PO line, newest PO first. */
export async function loadItemWisePurchaseHistory(f: { itemCode: string | null; supplier: string | null; fromDate: string | null; toDate: string | null }) {
  const where: Prisma.Sql[] = [Prisma.sql`o.doc_status::text = ${SUBMITTED}`];
  if (f.itemCode) where.push(Prisma.sql`i.item_code = ${f.itemCode}`);
  if (f.supplier) where.push(Prisma.sql`s.code = ${f.supplier}`);
  if (f.fromDate) where.push(Prisma.sql`o.transaction_date >= ${f.fromDate}::date`);
  if (f.toDate) where.push(Prisma.sql`o.transaction_date <= ${f.toDate}::date`);
  return db.$queryRaw<{
    po_id: string; item_code: string; item_name: string; item_group: string | null; description: string | null; qty: number; uom: string; rate: number; amount: number;
    purchase_order: string; transaction_date: string; supplier: string; supplier_name: string; project: string | null; received_qty: number; company: string;
  }[]>`
    SELECT o.id AS po_id, i.item_code, i.item_name, i.item_group, i.description, i.qty::float8 AS qty, i.uom, i.base_rate::float8 AS rate, i.base_amount::float8 AS amount,
      o.number AS purchase_order, ${d("o.transaction_date")} AS transaction_date, s.code AS supplier, s.supplier_name, i.project,
      COALESCE(i.received_qty, 0)::float8 AS received_qty, c.code AS company
    FROM purchase_orders o JOIN purchase_order_items i ON i.order_id = o.id JOIN purchase_suppliers s ON s.id = o.supplier_id JOIN purchase_companies c ON c.id = o.company_id
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY o.number DESC, i.idx
    LIMIT 20000`;
}

/** Items To Be Requested: the Bins whose projected qty is below zero, lowest first. */
export async function loadItemsToBeRequested() {
  return db.$queryRaw<{ item_code: string; warehouse: string; actual_qty: number; indented_qty: number; reserved_qty: number; ordered_qty: number; projected_qty: number }[]>`
    SELECT b.item_code, b.warehouse_code AS warehouse, b.actual_qty::float8 AS actual_qty, b.indented_qty::float8 AS indented_qty, b.reserved_qty::float8 AS reserved_qty,
      b.ordered_qty::float8 AS ordered_qty, b.projected_qty::float8 AS projected_qty
    FROM purchase_bins b JOIN purchase_items it ON it.code = b.item_code
    WHERE b.projected_qty < 0
    ORDER BY b.projected_qty ASC, b.item_code, b.warehouse_code`;
}

/**
 * Material Requests for which Supplier Quotations are not created: every submitted Purchase request row not Stopped
 * (no Supplier Quotation was ever made, on the old site or here), oldest first.
 */
export async function loadRequestsWithoutQuotations() {
  return db.$queryRaw<{ mr_id: string; material_request: string; date: string; item_code: string; qty: number; item_name: string | null; description: string | null; company: string }[]>`
    SELECT m.id AS mr_id, m.number AS material_request, ${d("m.transaction_date")} AS date, i.item_code, i.qty::float8 AS qty, i.item_name, i.description, m.company_code AS company
    FROM purchase_material_requests m JOIN purchase_material_request_items i ON i.request_id = m.id
    WHERE m.material_request_type = 'Purchase' AND m.doc_status::text = ${SUBMITTED} AND m.status <> 'Stopped'
    ORDER BY m.transaction_date ASC, m.number, i.idx
    LIMIT 20000`;
}
