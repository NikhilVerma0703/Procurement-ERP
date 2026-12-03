// Stock Consumption (owner, 03-12-2026: "a complete Stock Consumption Management system … if 450 kg of Resin is
// added, the available stock should automatically increase by 450 kg; if 35 kg is consumed, the available balance
// should automatically decrease by 35 kg").
//
// A consumption is a Material Issue Stock Entry, saved and submitted by the generic save (doc/doc-save.ts) exactly
// as one typed on the Stock Entry form: the same validation, the FIFO valuation, the negative-stock refusal, the
// stock ledger and the Bins, all in one transaction — so the balance falls the moment it is saved, and cancelling
// the entry gives the stock back. What the Consumables ERP adds is who consumed it: the department, the batch it
// went into, the station and the person, kept as the Stock Entry's custom fields (layouts/stock-entry.json,
// "Consumption" section; the old site's custom fields were kept the same way). The Consumables ERP's own stock
// list is not copied: the ledger stays the one stock figure (the integration blueprint, 03-12-2026).
// Server-only.
import "server-only";
import { z } from "zod";
import { siteDateTime } from "../doc/store";
import { db } from "../server/db";
import { stockBalanceAt } from "./stock-reconciliation";

/** How the Stock Entry records where a consumption was typed (custom_consumption_source). */
export const CONSUMPTION_SOURCE = "Stock Consumption";

const text = (max: number) => z.string().trim().max(max);

export const consumptionSchema = z.object({
  postingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as DD-MM-YYYY."),
  department: text(140).min(1, "Department is required."),
  warehouse: text(140).min(1, "Warehouse is required."),
  batch: text(60),
  station: text(60),
  usedBy: text(80),
  remarks: text(500),
  items: z
    .array(z.object({ itemCode: text(140).min(1, "Pick an item."), qty: z.number().finite().positive("Quantity must be more than 0.").max(1_000_000, "That quantity looks like a typo (over a million).") }))
    .min(1, "Add at least one item.")
    .max(50, "At most 50 items in one entry."),
});
export type ConsumptionInput = z.infer<typeof consumptionSchema>;

/**
 * The Stock Entry a consumption is saved as. A back-dated one keeps its date ("Edit Posting Date and Time"), at
 * the end of that day, so it comes after that day's receipts; today's is posted now.
 */
export function consumptionStockEntry(input: ConsumptionInput, company: string, now: Date = new Date()): Record<string, unknown> {
  const today = siteDateTime(now).slice(0, 10);
  const backDated = input.postingDate !== today;
  return {
    stock_entry_type: "Material Issue",
    purpose: "Material Issue",
    company,
    posting_date: input.postingDate,
    set_posting_time: backDated ? 1 : 0,
    ...(backDated ? { posting_time: "23:59:00" } : {}),
    from_warehouse: input.warehouse,
    custom_department: input.department,
    custom_consumed_for_batch: input.batch,
    custom_station: input.station,
    custom_used_by: input.usedBy,
    custom_consumption_source: CONSUMPTION_SOURCE,
    remarks: input.remarks,
    items: input.items.map((r, i) => ({ idx: i + 1, item_code: r.itemCode, qty: r.qty, s_warehouse: input.warehouse })),
  };
}

/** The company a warehouse belongs to (a consumption's Stock Entry is that company's). */
export async function companyOfWarehouse(warehouse: string): Promise<string | null> {
  const w = await db.purchaseWarehouse.findUnique({ where: { code: warehouse }, select: { isGroup: true, disabled: true, company: { select: { code: true } } } });
  if (!w || w.isGroup || w.disabled) return null;
  return w.company?.code ?? null;
}

/** What the form shows beside an item: its name, stock unit, and what is in the warehouse now. */
export async function itemAvailability(itemCode: string, warehouse: string): Promise<{ itemName: string; stockUom: string; available: number } | null> {
  const item = await db.purchaseItem.findUnique({ where: { code: itemCode }, select: { itemName: true, stockUom: true } });
  if (!item) return null;
  const now = siteDateTime(new Date());
  const available = warehouse ? (await stockBalanceAt(db, itemCode, warehouse, now.slice(0, 10), now.slice(11, 19))).qty : 0;
  return { itemName: item.itemName, stockUom: item.stockUom ?? "", available };
}

export interface ConsumptionRow {
  id: string;
  number: string;
  postingDate: string;
  status: "Draft" | "Submitted" | "Cancelled";
  department: string;
  batch: string;
  station: string;
  usedBy: string;
  warehouse: string;
  value: number;
  lines: { itemCode: string; itemName: string; qty: number; uom: string }[];
}

/** The latest consumptions: Material Issues that name a department (typed here, or on the Stock Entry form). */
export async function recentConsumption(limit = 30): Promise<ConsumptionRow[]> {
  const rows = await db.$queryRaw<
    { id: string; number: string; posting_date: Date; doc_status: string; legacy: Record<string, unknown> | null; from_warehouse: string | null; value: number }[]
  >`
    SELECT e.id, e.number, e.posting_date, e.doc_status::text AS doc_status, e.legacy, e.from_warehouse, e.total_outgoing_value::float8 AS value
    FROM purchase_stock_entries e
    WHERE e.purpose = 'Material Issue' AND COALESCE(e.legacy->>'custom_department', '') <> ''
    ORDER BY e.posting_date DESC, e.created_at DESC
    LIMIT ${limit}`;
  if (!rows.length) return [];
  const lines = await db.purchaseStockEntryDetail.findMany({
    where: { entryId: { in: rows.map((r) => r.id) } },
    select: { entryId: true, itemCode: true, itemName: true, qty: true, uom: true },
    orderBy: { idx: "asc" },
  });
  const byEntry = new Map<string, ConsumptionRow["lines"]>();
  for (const l of lines) byEntry.set(l.entryId, [...(byEntry.get(l.entryId) ?? []), { itemCode: l.itemCode, itemName: l.itemName ?? l.itemCode, qty: Number(l.qty), uom: l.uom ?? "" }]);
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    postingDate: r.posting_date.toISOString().slice(0, 10),
    status: r.doc_status === "Submitted" ? "Submitted" : r.doc_status === "Cancelled" ? "Cancelled" : "Draft",
    department: s(r.legacy?.custom_department),
    batch: s(r.legacy?.custom_consumed_for_batch),
    station: s(r.legacy?.custom_station),
    usedBy: s(r.legacy?.custom_used_by),
    warehouse: r.from_warehouse ?? "",
    value: r.value,
    lines: byEntry.get(r.id) ?? [],
  }));
}
