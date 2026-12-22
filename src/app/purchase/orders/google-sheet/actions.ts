"use server";

// Sync Now for the PO Tracking Register in Google Sheets (owner, 18-12-2026; docs/17).
// One-way: it reads the ERP and writes the sheet; nothing in the sheet is read back into a PO.
// Through the gate (the Procurement Manager or an admin) and the write seam (it is an outward call and
// it records its run in purchase_settings).
import { revalidatePath } from "next/cache";
import { mayOpenPoRegister } from "@/lib/purchase/access";
import { syncRegister } from "@/lib/purchase/gsheet/sync";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";

export interface SyncNowResult {
  queued: boolean;
  added: number;
  updatedRows: number;
  erpOrders: number;
  ms: number;
}

export async function syncNowAction(): Promise<ActionResult<SyncNowResult>> {
  const g = await purchaseGate("save");
  if (!g.ok || !g.user) return { ok: false, error: g.status === 401 ? purchaseRefusal(g) : "You are not permitted to do this." };
  if (!mayOpenPoRegister(g.user)) return { ok: false, error: "The Google Sheet Register is the Procurement Manager's." };
  const user = g.user;
  const w = await purchaseWrite(user, () => syncRegister(`Sync Now by ${user.email}`));
  if (!w.done) return { ok: false, error: w.refusal };
  const r = w.value;
  revalidatePath(PURCHASE_PATHS.ordersGoogleSheet);
  if (!r.ok) return { ok: false, error: r.error ?? "The sync failed." };
  return {
    ok: true,
    value: { queued: !!r.queued, added: r.counts?.added ?? 0, updatedRows: r.counts?.updatedRows ?? 0, erpOrders: r.counts?.erpOrders ?? 0, ms: r.ms ?? 0 },
  };
}
