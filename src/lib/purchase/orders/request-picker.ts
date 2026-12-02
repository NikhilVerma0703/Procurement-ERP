// What the PO form's Get Items From › Material Request and Tools › Link to Material Request read (the final Buying
// audit, 30-11-2026): the submitted Purchase requests a draft PO may take rows from, as purchase_order.js asked for
// them (material_request_type Purchase, docstatus 1, not Stopped, per_ordered < 100, the PO's company), each with its
// rows still to order; and, by item, the open request rows Link to Material Request matches. Plain SELECTs. Server only.

import "server-only";
import { db } from "../server/db";
import type { OpenRequestRow } from "./link-material-request";

export interface PickableRequest {
  name: string;
  transactionDate: string;
  scheduleDate: string | null;
  status: string;
  rows: { name: string; itemCode: string; itemName: string | null; qty: number; orderedQty: number; uom: string }[];
}

/** The requests the dialog offers (newest first, at most 100), a typed text narrowing them by name or item. */
export async function pickableRequests(company: string, search: string | null): Promise<PickableRequest[]> {
  const q = search?.trim() ? `%${search.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const heads = await db.$queryRaw<{ id: string; number: string; transaction_date: string; schedule_date: string | null; status: string }[]>`
    SELECT m.id, m.number, to_char(m.transaction_date, 'YYYY-MM-DD') AS transaction_date, to_char(m.schedule_date, 'YYYY-MM-DD') AS schedule_date, m.status
    FROM purchase_material_requests m
    WHERE m.material_request_type = 'Purchase' AND m.doc_status::text = 'Submitted' AND m.status <> 'Stopped' AND m.per_ordered < 100
      AND m.company_code = ${company}
      AND (${q}::text IS NULL OR m.number ILIKE ${q} OR EXISTS (SELECT 1 FROM purchase_material_request_items i WHERE i.request_id = m.id AND (i.item_code ILIKE ${q} OR i.item_name ILIKE ${q})))
    ORDER BY m.transaction_date DESC, m.number DESC
    LIMIT 100`;
  if (!heads.length) return [];
  const items = await db.purchaseMaterialRequestItem.findMany({
    where: { requestId: { in: heads.map((h) => h.id) } },
    select: { requestId: true, erpnextName: true, itemCode: true, itemName: true, qty: true, orderedQty: true, stockQty: true, uom: true },
    orderBy: [{ requestId: "asc" }, { idx: "asc" }],
  });
  return heads.map((h) => ({
    name: h.number, transactionDate: h.transaction_date, scheduleDate: h.schedule_date, status: h.status,
    rows: items
      .filter((i) => i.requestId === h.id && Number(i.orderedQty) < Number(i.stockQty))
      .map((i) => ({ name: i.erpnextName, itemCode: i.itemCode, itemName: i.itemName, qty: Number(i.qty), orderedQty: Number(i.orderedQty), uom: i.uom })),
  })).filter((h) => h.rows.length > 0);
}

/** get_linked_material_requests: for these items, the open Purchase request rows (per_ordered < 99.99), by item code. */
export async function openRequestRows(itemCodes: readonly string[]): Promise<OpenRequestRow[]> {
  if (!itemCodes.length) return [];
  const rows = await db.$queryRaw<{ mr_name: string; mr_item: string; item_code: string; qty: number }[]>`
    SELECT DISTINCT m.number AS mr_name, i.erpnext_name AS mr_item, i.item_code, (i.qty - i.ordered_qty)::float8 AS qty, m.transaction_date, i.idx
    FROM purchase_material_requests m JOIN purchase_material_request_items i ON i.request_id = m.id
    WHERE i.item_code = ANY(${[...new Set(itemCodes)]}::text[]) AND m.material_request_type = 'Purchase' AND m.per_ordered < 99.99
      AND m.doc_status::text = 'Submitted' AND m.status <> 'Stopped'
    ORDER BY i.item_code ASC, m.transaction_date, m.number, i.idx`;
  return rows.map((r) => ({ mrName: r.mr_name, mrItem: r.mr_item, itemCode: r.item_code, qty: r.qty }));
}
