"use server";

// The server actions of the Tools card's forms (final audit, 30-11-2026; docs/purchase/16): the Landed Cost
// Voucher's Get Items From Purchase Receipts, the Stock Reconciliation's Fetch Items from Warehouse, and the
// receipt's Create › Quality Inspection(s). Each starts with purchaseGate("stock"), writes only through
// purchaseWrite() and the generic save (doc/doc-save.ts), and answers { ok, error } (CLAUDE.md, seams).

import { revalidatePath } from "next/cache";
import { deleteInRounds, type BulkOutcome } from "@/lib/purchase/bulk-delete";
import { parseSelectedIds } from "@/lib/purchase/orders/selection";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { changeDocStatus, saveDoc } from "@/lib/purchase/doc/doc-save";
import { bulkEditField } from "@/lib/purchase/doc/bulk-edit";
import { loadDoc } from "@/lib/purchase/doc/list-data";
import { DOC_SCREENS } from "@/lib/purchase/doc/screens";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import { notifyAfter } from "@/lib/purchase/notify/dispatch";
import { db } from "@/lib/purchase/server/db";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";
import { LandedCostError } from "@/lib/purchase/stock/landed-cost-rules";
import { sampleSizeRefusal } from "@/lib/purchase/stock/quality-inspection-rules";
import { deleteReceipt } from "@/lib/purchase/stock/receipt-copy";
import { saveReceipt } from "@/lib/purchase/stock/receipt-save";
import type { QuickStockBalance } from "@/lib/purchase/stock/quick-stock-balance";
import {
  bundleRowsFor, landedCostItemsFor, ordersForReceiptList, quickStockBalanceFor, receiptWithOrdersFor, reconciliationItemsFor, requestsForStockEntryList,
  stockEntryWithRequestsFor,
} from "@/lib/purchase/stock/tool-reads";

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim().slice(0, 500);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const clean = (o: unknown): Doc =>
  Object.fromEntries(
    Object.entries((o ?? {}) as Doc)
      .filter(([k]) => /^[a-z_][a-z0-9_]*$/.test(k))
      .map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 500).map((r) => clean(r)) : typeof v === "string" ? v.slice(0, 2000) : v]),
  );

/** Get Items From Purchase Receipts: the voucher's rows made again from its receipts, the charges shared over them. */
export async function landedCostGetItemsAction(doc: unknown): Promise<ActionResult<Doc>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  try {
    return { ok: true, value: await landedCostItemsFor(clean(doc)) };
  } catch (e) {
    if (e instanceof LandedCostError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Fetch Items from Warehouse (stock_reconciliation.py get_items). */
export async function reconciliationFetchItemsAction(args: { warehouse: string; itemCode: string; ignoreEmptyStock: boolean; postingDate: string; postingTime: string; company: string }): Promise<ActionResult<Doc[]>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  if (!str(args?.warehouse)) return { ok: false, error: "Warehouse is mandatory" };
  const rows = await reconciliationItemsFor({
    warehouse: str(args.warehouse), itemCode: str(args.itemCode) || undefined, ignoreEmptyStock: args.ignoreEmptyStock !== false,
    postingDate: str(args.postingDate) || new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10), postingTime: str(args.postingTime), company: str(args.company),
  });
  return { ok: true, value: rows };
}

/**
 * Create › Quality Inspection(s) on a saved draft receipt (stock_controller.py make_quality_inspections): one
 * Incoming inspection per chosen row, inspected by the user, its Sample Size as typed (not above the row's
 * accepted quantity). Answers the inspections' ids and names.
 */
export async function makeQualityInspectionsAction(receiptId: string, items: unknown): Promise<ActionResult<{ id: string; name: string }[]>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const screen = DOC_SCREENS.find((s) => s.doctype === "Quality Inspection")!;
  const receipt = await db.purchaseReceipt.findUnique({ where: { id: String(receiptId).slice(0, 64) }, select: { number: true, docStatus: true } });
  if (!receipt) return { ok: false, error: "This Purchase Receipt no longer exists." };
  const rows = (Array.isArray(items) ? items : []).slice(0, 200).map((r) => clean(r));
  if (!rows.length) return { ok: false, error: "All items in this document already have a linked Quality Inspection." };
  for (const r of rows) {
    const why = sampleSizeRefusal({ item_name: str(r.item_name), item_code: str(r.item_code), sample_size: num(r.sample_size), qty: num(r.qty) });
    if (why) return { ok: false, error: why };
  }
  const made: { id: string; name: string }[] = [];
  const w = await purchaseWrite(user, async () => {
    for (const r of rows) {
      const res = await saveDoc(user, screen, {
        id: null, modified: null,
        doc: {
          inspection_type: "Incoming", inspected_by: user.email, reference_type: "Purchase Receipt", reference_name: receipt.number, item_code: str(r.item_code),
          description: str(r.description), sample_size: num(r.sample_size), item_serial_no: str(r.serial_no).split("\n")[0] || "", batch_no: str(r.batch_no),
        },
      });
      if (!res.ok) return res;
      made.push(res.value);
    }
    return { ok: true as const, value: made };
  });
  if (!w.done) return { ok: false, error: w.refusal };
  if (made.length) revalidatePath(screen.path);
  // The old site's e-mail notifications (lib/purchase/notify, docs/purchase/16): each inspection made is a new record.
  for (const m of made) notifyAfter("Quality Inspection", m.id, { isNew: true }, user.email);
  return w.value.ok ? { ok: true, value: made } : { ok: false, error: `${w.value.error}${made.length ? ` (${made.map((m) => m.name).join(", ")} made before it)` : ""}` };
}

/** Quick Stock Balance's get_stock_item_details. */
export async function quickStockBalanceAction(args: { warehouse: string; date: string; item?: string; barcode?: string }): Promise<ActionResult<QuickStockBalance>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  return quickStockBalanceFor({ warehouse: str(args?.warehouse), date: str(args?.date), item: str(args?.item) || undefined, barcode: str(args?.barcode) || undefined });
}

/** Get Items From › Material Request on a Stock Entry: the requests offered (by Purpose and a search). */
export async function requestsForStockEntryAction(purpose: string, q: string): Promise<ActionResult<{ name: string; scheduleDate: string; status: string; title: string }[]>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  return { ok: true, value: await requestsForStockEntryList(str(purpose), str(q).slice(0, 140)) };
}

/** …and the entry with the chosen requests' rows added. */
export async function stockEntryWithRequestsAction(names: unknown, doc: unknown): Promise<ActionResult<Doc>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const list = (Array.isArray(names) ? names : []).map((n) => str(n)).filter(Boolean).slice(0, 50);
  if (!list.length) return { ok: false, error: "Please select a Material Request" };
  const r = await stockEntryWithRequestsFor(list, clean(doc));
  return "error" in r ? { ok: false, error: String(r.error) } : { ok: true, value: r };
}

/** Get Items From › Product Bundle on a Material Request. */
export async function materialRequestRowsFromBundleAction(bundle: string, quantity: number, parent: unknown): Promise<ActionResult<Doc[]>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  if (!str(bundle)) return { ok: false, error: "Product Bundle is mandatory" };
  const r = await bundleRowsFor(str(bundle), num(quantity) || 0, clean(parent));
  return Array.isArray(r) ? { ok: true, value: r } : { ok: false, error: r.error };
}

// --- The Purchase Receipt's Delete, Amend and Get Items From › Purchase Order (stock/receipt-copy.ts) -----------

/** ⋯ › Delete of a draft or cancelled receipt. */
export async function deleteReceiptAction(id: string): Promise<ActionResult<{ number: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const w = await purchaseWrite(user, () => deleteReceipt(user, String(id).slice(0, 64)));
  if (!w.done) return { ok: false, error: w.refusal };
  if (w.value.ok) revalidatePath(PURCHASE_PATHS.receipts);
  return w.value;
}

/** The list's Actions › Delete over ticked receipts: each through the receipt's own Delete. */
export async function bulkDeleteReceiptsAction(ids: unknown): Promise<ActionResult<BulkOutcome>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const list = parseSelectedIds(ids);
  const found = await db.purchaseReceipt.findMany({ where: { id: { in: list } }, select: { id: true, number: true } });
  const names = new Map(found.map((r) => [r.id, r.number]));
  const w = await purchaseWrite(user, () =>
    deleteInRounds(list.map((id) => ({ id, name: names.get(id) ?? "" })), async (row) => {
      if (!names.has(row.id)) return "This Purchase Receipt no longer exists.";
      const r = await deleteReceipt(user, row.id);
      return r.ok ? null : r.error;
    }),
  );
  if (!w.done) return { ok: false, error: w.refusal };
  revalidatePath(PURCHASE_PATHS.receipts);
  return { ok: true, value: w.value };
}

/** The first save of an amendment (Amend on a cancelled receipt): saved as "<name>-1", amended_from kept. */
export async function saveAmendedReceiptAction(req: { amendFrom: string; doc: unknown }): Promise<ActionResult<{ id: string; number: string; modified: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const w = await purchaseWrite(user, () => saveReceipt(user, { id: null, doc: req.doc, modified: null, amendFrom: String(req.amendFrom).slice(0, 64) }));
  if (!w.done) return { ok: false, error: w.refusal };
  if (w.value.ok) {
    revalidatePath(PURCHASE_PATHS.receipts);
    // An amendment is a new Purchase Receipt (lib/purchase/notify, docs/purchase/16).
    notifyAfter("Purchase Receipt", w.value.value.id, { isNew: true }, user.email);
  }
  return w.value;
}

/** Get Items From › Purchase Order on a draft receipt: the POs offered. */
export async function ordersForReceiptAction(supplier: string, company: string, q: string): Promise<ActionResult<{ name: string; date: string; status: string; grandTotal: number }[]>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  if (!str(supplier)) return { ok: false, error: "Please Select a Supplier" };
  return { ok: true, value: await ordersForReceiptList(str(supplier), str(company), str(q).slice(0, 140)) };
}

/** …and the draft with their lines added. */
export async function receiptWithOrdersAction(names: unknown, doc: unknown): Promise<ActionResult<Doc>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const list = (Array.isArray(names) ? names : []).map((n) => str(n)).filter(Boolean).slice(0, 30);
  if (!list.length) return { ok: false, error: "Please select a Purchase Order" };
  const r = await receiptWithOrdersFor(list, clean(doc));
  return r.ok ? { ok: true, value: r.doc } : { ok: false, error: r.error };
}

// --- The generic Stock lists' Actions › Edit, Submit, Cancel (Frappe's bulk_update submit_cancel_or_update_docs) ----

/**
 * Each ticked record through its own save (Edit: one field set to one value), Submit or Cancel, one at a time, so a
 * refusal names its record and the others go on (lib/purchase/bulk-delete.ts deleteInRounds' reporting).
 */
export async function bulkDocAction(key: string, ids: unknown, op: "edit" | "submit" | "cancel", edit?: { field: string; value: unknown }): Promise<ActionResult<BulkOutcome>> {
  const s = DOC_SCREENS.find((x) => x.key === key);
  if (!s || !s.editable) return { ok: false, error: "Unknown record type." };
  if (!["edit", "submit", "cancel"].includes(op)) return { ok: false, error: "Not allowed." };
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const field = op === "edit" ? bulkEditField(s, String(edit?.field ?? "")) : null;
  if (op === "edit" && !field) return { ok: false, error: "This field cannot be edited in bulk." };
  const list = parseSelectedIds(ids);
  const w = await purchaseWrite(user, async () => {
    const named = new Map<string, string>();
    for (const id of list) {
      const d = await loadDoc(s, id);
      if (d) named.set(id, d.name);
    }
    const done: BulkOutcome["done"] = [];
    const failed: BulkOutcome["failed"] = [];
    for (const id of list) {
      const row = { id, name: named.get(id) ?? "" };
      const d = await loadDoc(s, id);
      if (!d) {
        failed.push({ ...row, error: `This ${s.doctype} no longer exists.` });
        continue;
      }
      const modified = String(d.doc.modified ?? "");
      const r =
        op === "cancel" ? await changeDocStatus(user, s, { id, modified, action: "cancel" })
          : await saveDoc(user, s, { id, modified, doc: op === "edit" ? { ...d.doc, [field!]: edit?.value ?? "" } : d.doc, submit: op === "submit" });
      if (r.ok) done.push(row);
      else failed.push({ ...row, error: `${row.name}: ${r.error}` });
    }
    return { done, failed };
  });
  if (!w.done) return { ok: false, error: w.refusal };
  revalidatePath(s.path);
  // Each record done through its own save, submit or cancel: its notifications (lib/purchase/notify, docs/purchase/16).
  for (const d of w.value.done) notifyAfter(s.doctype, d.id, op === "cancel" ? { cancelled: true } : { submitted: op === "submit" }, user.email);
  return { ok: true, value: w.value };
}
