"use server";

// The PO form's Get Items From › Material Request and Tools › Link to Material Request (purchase_order.js, ERPNext
// 14.92; the final Buying audit, 30-11-2026). Each passes purchaseGate("save") — the logins that raise POs — and only
// reads: the rows come back to the form, which the user saves as any other change.

import type { ActionResult, ItemRowValues } from "@/lib/purchase/orders/form-schema";
import { requestRowsForOrder, type RowInfo } from "@/lib/purchase/orders/form-load";
import { openRequestRows, pickableRequests, type PickableRequest } from "@/lib/purchase/orders/request-picker";
import type { OpenRequestRow } from "@/lib/purchase/orders/link-material-request";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";

const text = (v: unknown, max = 140) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The requests the Get Items From dialog lists. */
export async function pickableRequestsAction(company: string, search: string | null): Promise<ActionResult<PickableRequest[]>> {
  const g = await purchaseGate("save");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  if (!text(company)) return { ok: false, error: "Please set Company first" };
  return { ok: true, value: await pickableRequests(text(company), text(search) || null) };
}

/** The chosen requests' rows, mapped for the PO (make_purchase_order with filtered_children). */
export async function requestRowsAction(
  picked: { name: string; rowNames?: string[] | null }[],
  ctx: { company: string; taxCategory: string | null; transactionDate: string; setWarehouse: string | null; conversionRate: number },
): Promise<ActionResult<{ rows: ItemRowValues[]; rowInfo: RowInfo[] }>> {
  const g = await purchaseGate("save");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const list = (Array.isArray(picked) ? picked : []).slice(0, 50).map((p) => ({
    name: text(p?.name),
    rowNames: Array.isArray(p?.rowNames) ? p.rowNames.map((n) => text(n)).filter(Boolean).slice(0, 500) : null,
  })).filter((p) => p.name);
  if (!list.length) return { ok: false, error: "Select at least one Material Request" };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text(ctx?.transactionDate)) ? text(ctx.transactionDate) : new Date().toISOString().slice(0, 10);
  const r = await requestRowsForOrder(list, {
    company: text(ctx?.company), taxCategory: text(ctx?.taxCategory) || null, transactionDate: date, setWarehouse: text(ctx?.setWarehouse) || null,
    conversionRate: Number(ctx?.conversionRate) || 1,
  });
  return "error" in r ? { ok: false, error: r.error } : { ok: true, value: r };
}

/** Link to Material Request's read: the open request rows for these items. */
export async function openRequestRowsAction(itemCodes: string[]): Promise<ActionResult<OpenRequestRow[]>> {
  const g = await purchaseGate("save");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const codes = (Array.isArray(itemCodes) ? itemCodes : []).map((c) => text(c)).filter(Boolean).slice(0, 500);
  return { ok: true, value: await openRequestRows(codes) };
}
