// A Purchase Receipt's ⋯ › Duplicate, Amend and Delete, and its draft's Get Items From › Purchase Order (final
// audit, 30-11-2026; docs/purchase/16), as Frappe 14.101 and ERPNext 14.92.14 did them:
//   * Duplicate (frappe.model.copy_doc): the receipt's values for a new one, its no_copy fields left out, new rows;
//   * Amend (a cancelled receipt): the same copy keeping amended_from; saved as "<name>-1" (receipt-save.ts);
//   * Delete (a draft or a cancelled receipt; "Submitted Record cannot be deleted. You must Cancel it first."):
//     refused while another record names it (Frappe's check_if_doc_is_linked / _dynamically_linked: a Landed Cost
//     Voucher, a Quality Inspection, a return or an amendment, a Stock Entry row, a Gate Entry's Inward No); the
//     receipt's rows go with it, the deletion is recorded (Deleted Document, the ERP's action_log);
//   * Get Items From › Purchase Order (purchase_receipt.js map_current_doc over make_purchase_receipt): the chosen
//     POs' lines still to receive, added to the draft's rows (an empty first row removed), its taxes when it has none.
// Server-only.
import "server-only";
import { Prisma } from "@prisma/client";
import { newRowName, type Doc } from "../doc/store";
import { LAYOUTS } from "../doc/layouts";
import { siteToday } from "../format";
import type { ActionResult } from "../orders/form-schema";
import { logPurchaseDelete } from "../server/audit";
import type { PurchaseUser } from "../server/current-user";
import { db } from "../server/db";
import { seriesForDate } from "../financial-year";
import { receiptFromOrder } from "./receipt-map";
import { DEFAULT_RECEIPT_SERIES } from "./receipt-meta";
import { storedReceiptDoc } from "./receipt-save";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const TABLES: Record<string, string> = { items: "Purchase Receipt Item", taxes: "Purchase Taxes and Charges", services_items: "Services Items" };

/** The receipt's values for a new one (Duplicate), or for its amendment (Amend: a cancelled receipt only). */
export async function receiptCopyDoc(id: string, mode: "duplicate" | "amend"): Promise<{ ok: true; doc: Doc } | { ok: false; error: string }> {
  const stored = await storedReceiptDoc(id);
  if (!stored) return { ok: false, error: "This Purchase Receipt no longer exists." };
  if (mode === "amend" && stored.docStatus !== "CANCELLED") return { ok: false, error: "Only a cancelled Purchase Receipt can be amended." };
  const layout = LAYOUTS["Purchase Receipt"];
  const doc: Doc = { ...stored.doc, __islocal: 1, docstatus: 0, status: "Draft" };
  for (const k of ["name", "creation", "modified", "owner", "modified_by"]) delete doc[k];
  // copy_doc leaves out the no_copy fields; an amendment keeps them, but not amended_from's own (set on save).
  if (mode === "duplicate") for (const f of layout.fields) if (f.noCopy) delete doc[f.fieldname];
  delete doc.amended_from;
  for (const [table, child] of Object.entries(TABLES)) {
    const cl = LAYOUTS[child];
    doc[table] = rowsOf(doc[table]).map((r, i) => {
      const row: Doc = { ...r, __islocal: 1, name: newRowName(), idx: i + 1, docstatus: 0 };
      for (const k of ["parent", "parentfield", "parenttype", "creation", "modified", "owner", "modified_by"]) delete row[k];
      if (mode === "duplicate") for (const f of cl?.fields ?? []) if (f.noCopy) delete row[f.fieldname];
      return row;
    });
  }
  if (mode === "duplicate") {
    doc.posting_date = siteToday();
    doc.set_posting_time = 0;
    doc.naming_series = seriesForDate(str(stored.doc.naming_series) || DEFAULT_RECEIPT_SERIES, siteToday());
  }
  return { ok: true, doc };
}

/** Why the receipt may not be deleted (another record names it), or null. */
async function deleteRefusal(tx: Prisma.TransactionClient, number: string, id: string): Promise<string | null> {
  const linked = (doctype: string, other: string) => `Cannot delete or cancel because Purchase Receipt ${number} is linked with ${doctype} ${other}`;
  const lcv = await tx.purchaseLandedCostReceipt.findFirst({ where: { receiptDocument: number }, select: { voucher: { select: { number: true } } } });
  if (lcv) return linked("Landed Cost Voucher", lcv.voucher.number);
  const qi = await tx.purchaseQualityInspection.findFirst({ where: { referenceType: "Purchase Receipt", referenceName: number }, select: { number: true } });
  if (qi) return linked("Quality Inspection", qi.number);
  const [other] = await tx.$queryRaw<{ number: string }[]>`
    SELECT number FROM purchase_receipts WHERE id <> ${id} AND (legacy->>'return_against' = ${number} OR legacy->>'amended_from' = ${number}) LIMIT 1`;
  if (other) return linked("Purchase Receipt", other.number);
  const [se] = await tx.$queryRaw<{ number: string }[]>`
    SELECT e.number FROM purchase_stock_entry_details d JOIN purchase_stock_entries e ON e.id = d.entry_id
    WHERE d.legacy->>'reference_purchase_receipt' = ${number} LIMIT 1`;
  if (se) return linked("Stock Entry", se.number);
  const ge = await tx.purchaseGateEntry.findFirst({ where: { receiptNumber: number }, select: { number: true } });
  if (ge) return linked("Gate Entry", ge.number);
  return null;
}

/** Delete a draft or cancelled receipt (its ⋯ › Delete, the list's Actions › Delete). */
export async function deleteReceipt(user: PurchaseUser, id: string): Promise<ActionResult<{ number: string }>> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM purchase_receipts WHERE id = ${id} FOR UPDATE`;
    const r = await tx.purchaseReceipt.findUnique({ where: { id }, select: { number: true, docStatus: true, legacy: true } });
    if (!r) return { ok: false as const, error: "This Purchase Receipt no longer exists." };
    if (r.docStatus === "SUBMITTED") return { ok: false as const, error: "Submitted Record cannot be deleted. You must Cancel it first." };
    const why = await deleteRefusal(tx, r.number, id);
    if (why) return { ok: false as const, error: why };
    const stored = await storedReceiptDoc(id, tx);
    await tx.purchaseDocEvent.create({
      data: { source: "app", doctype: "Purchase Receipt", docName: r.number, kind: "DELETED", at: new Date(), byEmail: user.email, data: { doc: stored?.doc ?? r.legacy } as unknown as Prisma.InputJsonValue },
    });
    await tx.purchaseReceiptItem.deleteMany({ where: { receiptId: id } });
    await tx.purchaseReceiptTax.deleteMany({ where: { receiptId: id } });
    await tx.purchaseReceiptServiceItem.deleteMany({ where: { receiptId: id } });
    await tx.purchaseReceipt.delete({ where: { id } });
    await tx.purchaseLike.deleteMany({ where: { doctype: "Purchase Receipt", recordId: id } });
    await logPurchaseDelete(tx, "Purchase Receipt", r.number, id);
    return { ok: true as const, value: { number: r.number } };
  });
}

/** The POs Get Items From › Purchase Order offers: the supplier's submitted POs not Closed or On Hold, under 99.99 % received. */
export async function ordersForReceipt(supplier: string, company: string, q: string): Promise<{ name: string; date: string; status: string; grandTotal: number }[]> {
  if (!supplier) return [];
  const rows = await db.purchaseOrder.findMany({
    where: {
      docStatus: "SUBMITTED", status: { notIn: ["CLOSED", "ON_HOLD"] }, perReceived: { lt: 99.99 }, supplier: { code: supplier },
      ...(company ? { company: { code: company } } : {}), ...(q ? { number: { contains: q, mode: "insensitive" } } : {}),
    },
    select: { number: true, transactionDate: true, status: true, grandTotal: true },
    orderBy: { transactionDate: "desc" },
    take: 20,
  });
  return rows.map((o) => ({ name: o.number, date: o.transactionDate.toISOString().slice(0, 10), status: o.status, grandTotal: Number(o.grandTotal) }));
}

/** The draft with the chosen POs' lines added (map_current_doc: an empty first row removed; taxes when it has none). */
export async function receiptWithOrders(names: readonly string[], doc: Doc): Promise<{ ok: true; doc: Doc } | { ok: false; error: string }> {
  let out: Doc = { ...doc, items: rowsOf(doc.items).filter((r, i) => i > 0 || str(r.item_code)) };
  for (const name of names) {
    const o = await db.purchaseOrder.findUnique({ where: { number: name }, select: { id: true, supplier: { select: { code: true } } } });
    if (!o) return { ok: false, error: `Purchase Order ${name} not found` };
    if (str(out.supplier) && o.supplier.code !== str(out.supplier)) return { ok: false, error: `Purchase Order ${name} is of another supplier` };
    const made = await receiptFromOrder(o.id);
    if (!made.ok) return made;
    const had = rowsOf(out.items).length > 0;
    const items = [...rowsOf(out.items), ...rowsOf(made.doc.items)].map((r, i) => ({ ...r, idx: i + 1 }));
    // The first PO onto an empty receipt gives it the PO's header (get_mapped_doc onto the target); later ones only rows.
    out = had ? { ...out, items, taxes: rowsOf(out.taxes).length ? out.taxes : made.doc.taxes } : { ...made.doc, ...pick(out), items };
  }
  return { ok: true, doc: out };
}

/** What the draft already had that the PO's header must not replace (its name, series, dates, gate entry). */
function pick(d: Doc): Doc {
  const out: Doc = {};
  for (const k of ["name", "__islocal", "naming_series", "posting_date", "posting_time", "set_posting_time", "gate_entry", "bill_no", "bill_date", "docstatus", "status", "creation", "modified", "owner"]) if (k in d) out[k] = d[k];
  return out;
}
