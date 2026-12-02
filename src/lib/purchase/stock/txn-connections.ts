// The Connections tab of a Material Request and of a Delivery Note (final audit, 30-11-2026; docs/purchase/16), as
// ERPNext 14.92.14's material_request_dashboard.py and delivery_note_dashboard.py drew them — each group, each
// DocType with how many documents link to this one (through a field, or through this one's own rows' links). A
// DocType this module does not hold counts what the imported rows name (Sales Order, Sales Invoice) or 0 (Request
// for Quotation, Supplier Quotation, Pick List, Work Order, Shipment, Delivery Trip, Auto Repeat: none on the old
// site linked to these). Server-only.
import "server-only";
import type { Prisma } from "@prisma/client";
import { docRecordPath, orderPath, PURCHASE_PATHS, receiptPath } from "../routes";
import type { ConnectionGroup } from "./connections";

type Db = Prisma.TransactionClient | typeof import("../server/db").db;
const one = (ids: string[], href: (id: string) => string) => (ids.length === 1 ? href(ids[0]) : null);

export async function materialRequestConnections(db: Db, name: string): Promise<ConnectionGroup[]> {
  const q = (db as Prisma.TransactionClient).$queryRaw.bind(db);
  const [pos, entries, receipts, dims] = await Promise.all([
    q<{ id: string }[]>`SELECT DISTINCT o.id FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.order_id WHERE i.material_request = ${name}`,
    q<{ id: string }[]>`SELECT DISTINCT e.id FROM purchase_stock_entry_details d JOIN purchase_stock_entries e ON e.id = d.entry_id WHERE d.legacy->>'material_request' = ${name}`,
    q<{ id: string }[]>`SELECT DISTINCT r.id FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id = i.receipt_id WHERE i.material_request = ${name}`,
    q<{ so: number; project: number; cc: number }[]>`
      SELECT COUNT(DISTINCT NULLIF(i.legacy->>'sales_order', ''))::int AS so, COUNT(DISTINCT NULLIF(i.legacy->>'project', ''))::int AS project,
             COUNT(DISTINCT NULLIF(i.legacy->>'cost_center', ''))::int AS cc
      FROM purchase_material_request_items i JOIN purchase_material_requests m ON m.id = i.request_id WHERE m.number = ${name}`,
  ]);
  const d = dims[0] ?? { so: 0, project: 0, cc: 0 };
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
  return [
    {
      label: "Reference",
      items: [
        { doctype: "Sales Order", count: d.so, href: null },
        { doctype: "Request for Quotation", count: 0, href: null },
        { doctype: "Supplier Quotation", count: 0, href: null },
        { doctype: "Purchase Order", count: pos.length, href: one(ids(pos), orderPath) },
      ],
    },
    {
      label: "Stock",
      items: [
        { doctype: "Stock Entry", count: entries.length, href: one(ids(entries), (id) => docRecordPath(PURCHASE_PATHS.stockEntries, id)) },
        { doctype: "Purchase Receipt", count: receipts.length, href: one(ids(receipts), receiptPath) },
        { doctype: "Pick List", count: 0, href: null },
      ],
    },
    { label: "Manufacturing", items: [{ doctype: "Work Order", count: 0, href: null }] },
    { label: "Internal Transfer", items: [{ doctype: "Sales Order", count: d.so, href: null }] },
    {
      label: "Accounting Dimensions",
      items: [
        { doctype: "Project", count: d.project, href: null },
        { doctype: "Cost Center", count: d.cc, href: null },
      ],
    },
  ];
}

export async function deliveryNoteConnections(db: Db, name: string): Promise<ConnectionGroup[]> {
  const q = (db as Prisma.TransactionClient).$queryRaw.bind(db);
  const [rows, slips, qis, entries, receipts] = await Promise.all([
    q<{ si: number; so: number; mr: number; po: number }[]>`
      SELECT COUNT(DISTINCT NULLIF(i.legacy->>'against_sales_invoice', ''))::int AS si, COUNT(DISTINCT NULLIF(i.legacy->>'against_sales_order', ''))::int AS so,
             COUNT(DISTINCT NULLIF(i.legacy->>'material_request', ''))::int AS mr, COUNT(DISTINCT NULLIF(i.legacy->>'purchase_order', ''))::int AS po
      FROM purchase_delivery_note_items i JOIN purchase_delivery_notes n ON n.id = i.delivery_note_id WHERE n.number = ${name}`,
    q<{ id: string }[]>`SELECT id FROM purchase_packing_slips WHERE delivery_note_code = ${name}`,
    q<{ id: string }[]>`SELECT id FROM purchase_quality_inspections WHERE reference_type = 'Delivery Note' AND reference_name = ${name}`,
    q<{ id: string }[]>`SELECT id FROM purchase_stock_entries WHERE legacy->>'delivery_note_no' = ${name}`,
    q<{ id: string }[]>`SELECT id FROM purchase_receipts WHERE legacy->>'inter_company_reference' = ${name}`,
  ]);
  const d = rows[0] ?? { si: 0, so: 0, mr: 0, po: 0 };
  const ids = (r: { id: string }[]) => r.map((x) => x.id);
  return [
    {
      label: "Related",
      items: [
        { doctype: "Sales Invoice", count: d.si, href: null },
        { doctype: "Packing Slip", count: slips.length, href: one(ids(slips), (id) => docRecordPath(PURCHASE_PATHS.packingSlips, id)) },
        { doctype: "Delivery Trip", count: 0, href: null },
      ],
    },
    {
      label: "Reference",
      items: [
        { doctype: "Sales Order", count: d.so, href: null },
        { doctype: "Shipment", count: 0, href: null },
        { doctype: "Quality Inspection", count: qis.length, href: one(ids(qis), (id) => docRecordPath(PURCHASE_PATHS.qualityInspections, id)) },
      ],
    },
    { label: "Returns", items: [{ doctype: "Stock Entry", count: entries.length, href: one(ids(entries), (id) => docRecordPath(PURCHASE_PATHS.stockEntries, id)) }] },
    { label: "Subscription", items: [{ doctype: "Auto Repeat", count: 0, href: null }] },
    {
      label: "Internal Transfer",
      items: [
        { doctype: "Material Request", count: d.mr, href: null },
        { doctype: "Purchase Order", count: d.po, href: null },
        { doctype: "Purchase Receipt", count: receipts.length, href: one(ids(receipts), receiptPath) },
      ],
    },
  ];
}
