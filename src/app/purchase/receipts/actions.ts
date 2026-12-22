"use server";

// The Purchase Receipt form's server actions (Phase II, owner 21-11-2026). Each starts with
// purchaseGate("stock") — Thiru R's part of the ERP — and returns { ok, error, fieldErrors }.
// ERP merge review, 25 Nov 2026: every write runs through purchaseWrite() (CLAUDE.md, seams), so
// under View-as (or the view-only login) the form gets the module's refusal, not the error page
// (tests/purchaseWriteSeam.test.ts, tests/purchase/write-seam.test.ts).
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import { PURCHASE_PATHS, receiptPath } from "@/lib/purchase/routes";
import { syncRegisterAfter } from "@/lib/purchase/gsheet/trigger";
import { notifyAfter } from "@/lib/purchase/notify/dispatch";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";
import { cancelReceipt, saveReceipt } from "@/lib/purchase/stock/receipt-save";
import { setReceiptStatus } from "@/lib/purchase/stock/receipt-close";

export async function saveReceiptAction(req: { id: string | null; doc: unknown; modified: string | null }): Promise<ActionResult<{ id: string; number: string; modified: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  // ERP merge review, 25 Nov 2026: through the View-as seam.
  const w = await purchaseWrite(user, () => saveReceipt(user, { id: typeof req.id === "string" ? req.id : null, doc: req.doc, modified: typeof req.modified === "string" ? req.modified : null }));
  if (!w.done) return { ok: false, error: w.refusal };
  const r = w.value;
  if (r.ok) {
    revalidatePath(PURCHASE_PATHS.receipts);
    revalidatePath(receiptPath(r.value.id));
    // The old site's e-mail notifications (lib/purchase/notify, docs/purchase/16): after the answer.
    notifyAfter("Purchase Receipt", r.value.id, { isNew: typeof req.id !== "string" || !req.id }, user.email);
  }
  return r;
}

/** Submit a saved draft (its Submit): saved again with every check, then posted (stock/receipt-submit.ts). */
export async function submitReceiptAction(req: { id: string; doc: unknown; modified: string | null }): Promise<ActionResult<{ id: string; number: string; modified: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  // ERP merge review, 25 Nov 2026: through the View-as seam (the submission posts the stock ledger).
  const w = await purchaseWrite(user, () => saveReceipt(user, { id: String(req.id), doc: req.doc, modified: typeof req.modified === "string" ? req.modified : null, submit: true }));
  if (!w.done) return { ok: false, error: w.refusal };
  const r = w.value;
  if (r.ok) {
    revalidatePath(PURCHASE_PATHS.receipts);
    revalidatePath(receiptPath(r.value.id));
    revalidatePath(PURCHASE_PATHS.gateEntries);
    notifyAfter("Purchase Receipt", r.value.id, { submitted: true }, user.email);
    // The receipt moved its POs' status (To Bill…): the PO Tracking Register follows (docs/17).
    syncRegisterAfter("Purchase Receipt submitted");
  }
  return r;
}

/** Cancel a submitted receipt (its Cancel). */
export async function cancelReceiptAction(req: { id: string; modified: string | null }): Promise<ActionResult<{ id: string; number: string; modified: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  // ERP merge review, 25 Nov 2026: through the View-as seam (the cancellation reverses the stock ledger).
  const w = await purchaseWrite(user, () => cancelReceipt(user, { id: String(req.id), modified: typeof req.modified === "string" ? req.modified : null }));
  if (!w.done) return { ok: false, error: w.refusal };
  const r = w.value;
  if (r.ok) {
    revalidatePath(PURCHASE_PATHS.receipts);
    revalidatePath(receiptPath(r.value.id));
    revalidatePath(PURCHASE_PATHS.gateEntries);
    syncRegisterAfter("Purchase Receipt cancelled");
  }
  return r;
}

/** A submitted receipt's Status › Close / Re-open (stock/receipt-close.ts). */
export async function setReceiptStatusAction(req: { id: string; modified: string | null; status: "Closed" | "Reopen" }): Promise<ActionResult<{ id: string; status: string; modified: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  if (req?.status !== "Closed" && req?.status !== "Reopen") return { ok: false, error: "Not allowed." };
  const user = g.user;
  const w = await purchaseWrite(user, () => setReceiptStatus(user, { id: String(req.id), modified: typeof req.modified === "string" ? req.modified : null, status: req.status }));
  if (!w.done) return { ok: false, error: w.refusal };
  if (w.value.ok) {
    revalidatePath(PURCHASE_PATHS.receipts);
    revalidatePath(receiptPath(w.value.value.id));
  }
  return w.value;
}
