// The Stock Transactions' remaining "Get Items From" and "Create" buttons (final audit, 30-11-2026;
// docs/purchase/16), as ERPNext 14.92.14 drew them:
//   * Stock Entry, a draft: Create › Material Request (stock_entry.js refresh: a new request whose rows are the
//     entry's — item, name, UOMs, conversion factor, group, description, image, qty, and the source warehouse);
//   * Stock Entry, a draft: Get Items From › Material Request (map_current_doc over material_request.py
//     make_stock_entry: submitted requests of the chosen Purpose — Material Transfer, Material Issue, Customer
//     Provided — not Transferred, Issued, Cancelled or Stopped; their rows added to the entry's, an empty first
//     row removed). 7,196 of the old site's 11,227 entry rows came from a request;
//   * Material Request, a draft: Get Items From › Product Bundle (buying.js get_items_from_product_bundle,
//     packed_item.py): the bundle's items, each its qty × the quantity asked for, with the item's values.
// Server-only.
import "server-only";
import type { Prisma } from "@prisma/client";
import { flt } from "../calc/pymath";
import { materialRequestRowDetails } from "./material-request";
import { stockEntryFromMaterialRequest } from "./stock-entry";

type Db = Prisma.TransactionClient | typeof import("../server/db").db;
type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const rowName = () => Math.random().toString(36).slice(2, 12);

/** A new Material Request made from a Stock Entry's rows (Create › Material Request on the entry). */
export async function materialRequestFromStockEntry(db: Db, entryId: string, base: Doc): Promise<Doc | { error: string }> {
  const e = await db.purchaseStockEntry.findUnique({ where: { id: entryId }, select: { number: true, docStatus: true, workOrder: true, details: { orderBy: { idx: "asc" }, select: { legacy: true } } } });
  if (!e) return { error: "Stock Entry not found" };
  if (e.docStatus !== "DRAFT") return { error: `Stock Entry ${e.number} is not a draft` };
  const rows = e.details.map((r) => (r.legacy ?? {}) as Record<string, unknown>).filter((r) => str(r.item_code));
  if (!rows.length) return { error: `Stock Entry ${e.number} has no items` };
  return {
    ...base,
    work_order: e.workOrder ?? "",
    items: rows.map((r, i) => ({
      __islocal: 1, name: rowName(), idx: i + 1, docstatus: 0,
      item_code: str(r.item_code), item_name: str(r.item_name), uom: str(r.uom), stock_uom: str(r.stock_uom), conversion_factor: num(r.conversion_factor) || 1,
      item_group: str(r.item_group), description: str(r.description), image: str(r.image), qty: num(r.qty), warehouse: str(r.s_warehouse),
      stock_qty: flt(num(r.qty) * (num(r.conversion_factor) || 1), 9), schedule_date: str(base.schedule_date),
    })),
  };
}

/** The requests Get Items From › Material Request offers on a Stock Entry (map_current_doc's get_query_filters). */
export async function requestsForStockEntry(db: Db, purpose: string, q: string): Promise<{ name: string; scheduleDate: string; status: string; title: string }[]> {
  const allowed = ["Material Transfer", "Material Issue", "Customer Provided"];
  if (!allowed.includes(purpose)) return [];
  const rows = await db.purchaseMaterialRequest.findMany({
    where: {
      docStatus: "SUBMITTED", materialRequestType: purpose, status: { notIn: ["Transferred", "Issued", "Cancelled", "Stopped"] },
      ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] } : {}),
    },
    select: { number: true, scheduleDate: true, status: true, title: true },
    orderBy: { number: "desc" },
    take: 20,
  });
  return rows.map((r) => ({ name: r.number, scheduleDate: r.scheduleDate ? r.scheduleDate.toISOString().slice(0, 10) : "", status: r.status, title: r.title ?? "" }));
}

/** The entry with the chosen requests' rows added (make_stock_entry per request, onto the entry as it is). */
export async function stockEntryWithRequests(db: Db, names: readonly string[], doc: Doc): Promise<Doc | { error: string }> {
  let out: Doc = { ...doc, items: rowsOf(doc.items).filter((r, i) => i > 0 || str(r.item_code)) };
  for (const name of names) {
    const made = await stockEntryFromMaterialRequest(db as never, name, { ...out, items: [] });
    if ("error" in made) return { error: String(made.error) };
    const items = [...rowsOf(out.items), ...rowsOf(made.items)].map((r, i) => ({ ...r, idx: i + 1 }));
    out = { ...made, items };
  }
  return out;
}

/** Get Items From › Product Bundle on a Material Request: the bundle's items × the quantity. */
export async function materialRequestRowsFromBundle(db: Db, bundle: string, quantity: number, parent: Doc): Promise<Doc[] | { error: string }> {
  const [b] = await (db as Prisma.TransactionClient).$queryRaw<{ legacy: Doc | null }[]>`SELECT legacy FROM purchase_documents WHERE doctype = 'Product Bundle' AND erpnext_name = ${bundle} LIMIT 1`;
  if (!b) return { error: `Could not find Product Bundle: ${bundle}` };
  const out: Doc[] = [];
  for (const it of rowsOf(b.legacy?.items)) {
    const row: Doc = { item_code: str(it.item_code), qty: flt(quantity * num(it.qty), 9) };
    const details = await materialRequestRowDetails(db as never, row, parent);
    out.push({ __islocal: 1, name: rowName(), docstatus: 0, ...row, ...details, idx: 0 });
  }
  return out;
}
