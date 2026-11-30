// A submitted receipt's Status › Close and Status › Re-open (owner, 30-11-2026), as ERPNext 14.92 did it
// (purchase_receipt.py update_purchase_receipt_status → update_status → set_status(update=True)): Close
// sets the status "Closed"; Re-open works it out again from the status map (Completed when fully billed,
// Return Issued when fully returned, else To Bill). The change is stored with the record's modified time,
// and the timeline gets its label line ("Closed", "To Bill"), as Frappe's add_comment("Label") wrote it.
// Nothing else moves: closing a receipt touched neither the stock nor its POs. Server only.
import "server-only";
import { Prisma } from "@prisma/client";
import { flt } from "../calc/pymath";
import { siteDateTime } from "../doc/store";
import type { ActionResult } from "../orders/form-schema";
import type { PurchaseUser } from "../server/current-user";
import { db } from "../server/db";

/** The status a submitted receipt takes when it is not closed (status_updater's map, last rule that holds). */
export function openReceiptStatus(perBilled: number, perReturned: number): string {
  if (flt(perBilled, 2) === 100) return "Completed";
  if (flt(perReturned, 2) === 100) return "Return Issued";
  return "To Bill";
}

export async function setReceiptStatus(
  user: PurchaseUser,
  req: { id: string; modified: string | null; status: "Closed" | "Reopen" },
): Promise<ActionResult<{ id: string; status: string; modified: string }>> {
  return db.$transaction(async (tx) => {
    const r = await tx.purchaseReceipt.findUnique({ where: { id: req.id }, select: { id: true, number: true, docStatus: true, status: true, legacy: true } });
    if (!r) return { ok: false as const, error: "This Purchase Receipt no longer exists." };
    if (r.docStatus !== "SUBMITTED") return { ok: false as const, error: "Only a submitted Purchase Receipt can be closed or re-opened." };
    const legacy = (r.legacy ?? {}) as Record<string, unknown>;
    if (req.modified && String(legacy.modified ?? "") !== req.modified) {
      return { ok: false as const, error: "Document has been modified after you have opened it. Please refresh to get the latest document." };
    }
    const status = req.status === "Closed" ? "Closed" : openReceiptStatus(Number(legacy.per_billed ?? 0), Number(legacy.per_returned ?? 0));
    if (status === r.status) return { ok: false as const, error: `Purchase Receipt ${r.number} is already ${status}` };
    const now = new Date();
    const stamp = siteDateTime(now);
    await tx.purchaseReceipt.update({
      where: { id: r.id },
      data: { status, updatedBy: user.email, legacy: { ...legacy, status, modified: stamp, modified_by: user.email } as Prisma.InputJsonObject },
    });
    await tx.purchaseDocEvent.create({ data: { source: "app", doctype: "Purchase Receipt", docName: r.number, kind: "LABEL", at: now, byEmail: user.email, content: status } });
    return { ok: true as const, value: { id: r.id, status, modified: stamp } };
  });
}
